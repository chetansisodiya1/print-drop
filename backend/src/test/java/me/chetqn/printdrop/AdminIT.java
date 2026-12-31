package me.chetqn.printdrop;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;

import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.apache.commons.codec.binary.Base32;
import org.junit.jupiter.api.AutoClose;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;

class AdminIT extends FeatureFixtures {
    @AutoClose static final TestServices SERVICES = new TestServices();
    @DynamicPropertySource
    static void configureServices(DynamicPropertyRegistry props) { SERVICES.configure(props); }
    @Override TestIssuer issuer() { return SERVICES.issuer; }

    static final String ROOT = "/api/admin";
    static final String ACCESS = ROOT + "/access";
    static final String ADMINS = ROOT + "/admins";
    static final String SETUP_KEY = "ab".repeat(32);

    @BeforeEach
    void resetSecurity() {
        db.sql("DELETE FROM admin_setup").update();
        db.sql("DELETE FROM admin_accounts").update();
        db.sql("DELETE FROM admin_activity").update();
        db.sql("""
                UPDATE platform_settings SET first_admin_at=NULL, registration_enabled=TRUE, maintenance=FALSE,
                    max_print_files=5, max_upload_mb=20, revision=0
                """).update();
    }

    record Enrolled(String id, String secret, String recovery, ApiClient client) {}

    Enrolled enroll() throws Exception {
        String id = uuid();
        var client = new ApiClient(port);
        client.login(issuer(), id);
        var access = client.get(ACCESS, 200);
        assertThat(access.get("accountId").asString()).isEqualTo(id);
        assertThat(access.get("admin").asBoolean()).isFalse();
        return setup(client, id, Map.of());
    }

    Enrolled setup(ApiClient client, String id, Map<String,String> input) throws Exception {
        var begin = client.request("POST", ACCESS + "/start", input, 200);
        String secret = begin.get("secret").asString();
        assertThat(secret).matches("[A-Z2-7]{32}");
        var answer = client.request("POST", ACCESS + "/confirm", Map.of("code", otp(secret, clock.instant())), 200);
        assertThat(answer.get("recoveryKey").asString()).matches("[0-9a-f]{32}");
        return new Enrolled(id, secret, answer.get("recoveryKey").asString(), client);
    }

    static String otp(String secret, Instant time) throws Exception {
        var mac = Mac.getInstance("HmacSHA1");
        mac.init(new SecretKeySpec(new Base32().decode(secret), "HmacSHA1"));
        var digest = mac.doFinal(ByteBuffer.allocate(8).putLong(time.getEpochSecond() / 30).array());
        int offset = digest[19] & 15;
        return String.format(Locale.ROOT, "%06d", (ByteBuffer.wrap(digest, offset, 4).getInt() & 0x7fffffff) % 1000000);
    }

    String next(Enrolled user) throws Exception {
        at(clock.instant().plusSeconds(30));
        return otp(user.secret(), clock.instant());
    }

    void invite(Enrolled user) throws Exception {
        db.sql("""
                INSERT INTO admin_setup(slot,account_id,proof_digest,expires_at)
                SELECT 1,id,?,UTC_TIMESTAMP()+INTERVAL 10 MINUTE FROM admin_accounts WHERE subject=?
                """).params(MessageDigest.getInstance("SHA-256").digest(SETUP_KEY.getBytes(UTF_8)), user.id()).update();
    }

    JsonNode activate(Enrolled user) throws Exception {
        invite(user);
        return user.client().request("POST", ACCESS + "/unlock", Map.of("setupKey", SETUP_KEY, "code", next(user)), 200);
    }

    static boolean hasMysql() {
        return Arrays.stream(System.getenv("PATH").split(":")).anyMatch(dir -> Files.isExecutable(Path.of(dir, "mysql")));
    }

    private String runScript(String id, int status) throws Exception {
        var script = SERVICES.bootstrap().redirectError(ProcessBuilder.Redirect.INHERIT).start();
        try (var input = script.getOutputStream()) { input.write((id+"\n").getBytes(UTF_8)); }
        var lines = new String(script.getInputStream().readAllBytes(), UTF_8).lines().toList();
        assertThat(script.waitFor()).isEqualTo(status);
        return lines.stream().filter(s -> s.matches("[0-9a-f]{64}")).findFirst().orElse("");
    }

    @Test
    @EnabledIf("hasMysql")
    void operatorScriptReissuesAndPermanentlyClosesAfterFirstActivation() throws Exception {
        var u = enroll();
        assertThat(u.client().get(ACCESS, 200).get("setupMode").asString()).isEqualTo("--local");
        assertThat(runScript(uuid(), 1)).isEmpty();
        String old = runScript(u.id(), 0);
        String key = runScript(u.id(), 0);
        assertThat(key).hasSize(64).isNotEqualTo(old);
        var api = u.client();
        String code = next(u);
        api.request("POST", ACCESS + "/unlock", Map.of("setupKey", old, "code", code), 400);
        api.request("POST", ACCESS + "/unlock", Map.of("setupKey", key, "code", code), 200);
        assertThat(runScript(u.id(), 1)).isEmpty();
        assertThat(db.sql("SELECT COUNT(*) FROM admin_setup").query(Integer.class).single()).isZero();
    }

    @Test
    void firstAdminIsBoundToOneIdentityAndUnlockIsSessionSpecific() throws Exception {
        guest.get(ACCESS, 401);
        guest.get(ROOT + "/overview", 401);
        var u = enroll();
        var api = u.client();
        var other = enroll();
        var second = new ApiClient(port);
        second.login(issuer(), u.id());
        invite(u);
        assertThat(api.get(ACCESS, 200).get("inviteUntil").isNull()).isFalse();
        assertThat(other.client().get(ACCESS, 200).get("inviteUntil").isNull()).isTrue();
        other.client().request("POST", ACCESS + "/unlock", Map.of("code", next(other), "setupKey", SETUP_KEY), 409);
        String otp = next(u);
        String original = api.cookie;
        String csrf = api.csrf;
        api.csrf = "";
        api.request("POST", ACCESS + "/unlock", Map.of("code", otp, "setupKey", SETUP_KEY), 403);
        api.csrf = csrf;
        api.request("POST", ACCESS + "/unlock", Map.of("code", otp), 403);
        var state = api.request("POST", ACCESS + "/unlock", Map.of("code", otp, "setupKey", SETUP_KEY), 200);
        assertThat(state.get("admin").asBoolean()).isTrue();
        assertThat(state.get("unlockedUntil").isNull()).isFalse();
        assertThat(api.cookie).isNotEqualTo(original);
        assertThat(second.get(ACCESS, 200).get("unlockedUntil").isNull()).isTrue();
        second.request("POST", ACCESS + "/unlock", Map.of("code", otp), 400);
        api.request("POST", ADMINS + "/check", Map.of("accountId", other.id()), 200);
        second.request("POST", ADMINS + "/check", Map.of("accountId", other.id()), 403);
        at(clock.instant().plusSeconds(900));
        api.request("POST", ADMINS + "/check", Map.of("accountId", other.id()), 403);
        api.request("POST", ACCESS + "/unlock", Map.of("code", next(u)), 200);
        api.request("POST", ACCESS + "/lock", null, 204);
        api.request("POST", ADMINS + "/check", Map.of("accountId", other.id()), 403);
        api.request("POST", ACCESS + "/unlock", Map.of("code", next(u)), 200);
        api.login(issuer(), u.id());
        assertThat(api.get(ACCESS, 200).get("unlockedUntil").isNull()).isTrue();
    }

    @Test
    void onlyAnUnlockedAdminCanGrantAndRevocationSurvivesAnotherGrant() throws Exception {
        var a = enroll();
        var b = enroll();
        activate(a);
        var admin = a.client();
        var target = b.client();
        target.request("PUT", ADMINS, Map.of("accountId", a.id(), "grant", false, "version", 2, "code", next(b)), 403);
        admin.request("PUT", ADMINS, Map.of("accountId", a.id(), "grant", false, "version", 2, "code", next(a)), 409);
        admin.request("POST", ADMINS + "/check", Map.of("accountId", uuid()), 400);
        var grant = Map.of("accountId", b.id(), "grant", true, "version", 1, "code", next(a));
        admin.request("PUT", ADMINS, grant, 204);
        admin.request("PUT", ADMINS, grant, 409);
        target.request("POST", ADMINS + "/check", Map.of("accountId", a.id()), 403);
        target.request("POST", ACCESS + "/unlock", Map.of("code", next(b)), 200);
        target.request("POST", ADMINS + "/check", Map.of("accountId", a.id()), 200);
        admin.request("PUT", ADMINS, Map.of("accountId", b.id(), "grant", false, "version", 2, "code", next(a)), 204);
        target.request("POST", ADMINS + "/check", Map.of("accountId", a.id()), 403);
        admin.request("PUT", ADMINS, Map.of("accountId", b.id(), "grant", true, "version", 3, "code", next(a)), 204);
        target.request("POST", ADMINS + "/check", Map.of("accountId", a.id()), 403);
        assertThat(db.sql("SELECT action FROM admin_activity ORDER BY id").query(String.class).list())
                .containsExactly("FIRST_ADMIN", "ADMIN_GRANTED", "UNLOCK", "ADMIN_REVOKED", "ADMIN_GRANTED");
    }

    @Test
    void recoveryRotatesAuthenticatorAndInvalidatesSessionsAndOldBackup() throws Exception {
        var a = enroll();
        activate(a);
        var another = new ApiClient(port);
        another.login(issuer(), a.id());
        another.request("POST", ACCESS + "/start", Map.of(), 400);
        var backup = Map.of("recoveryKey", a.recovery());
        var b = setup(another, a.id(), backup);
        a.client().request("POST", ADMINS + "/check", Map.of("accountId", a.id()), 403);
        another.request("POST", ACCESS + "/start", backup, 400);
        another.request("POST", ACCESS + "/unlock", Map.of("code", next(b)), 200);
        var status = another.get(ACCESS, 200).toString();
        assertThat(status).doesNotContain(a.recovery(), a.secret(), b.recovery(), b.secret());
    }

    String shopId() {
        return db.sql("SELECT id FROM shops WHERE slug=?").param(counter.shop().slug()).query(String.class).single();
    }

    @Test
    void adminReportsArePrivateAggregatesAndNeverGrantAccessToAShop() throws Exception {
        var admin = enroll();
        var client = admin.client();
        for (String path : List.of("overview","activity","admins","events","settings","storage","sources","shops","members")) {
            owner.get(ROOT + "/" + path, 403);
            client.get(ROOT + "/" + path, 403);
        }
        activate(admin);
        var plan = guest.post(counter.front() + "/jobs", Map.of("files", List.of(file(PDF))), uuid(), 200);
        var job = plan.get("jobId").asString();
        db.sql("UPDATE print_jobs SET submitted_at=?,status='COLLECTED' WHERE id=?")
                .params(me.chetqn.printdrop.repository.SqlTime.utc(clock.instant()),job).update();
        db.sql("""
                INSERT INTO payments(request_id,shop_id,kind,code,amount,method,paid_at,reference_no)
                VALUES (?,?,'PRINT','A123',5299,'UPI',?,'keep-private')
                """).params(job,shopId(),me.chetqn.printdrop.repository.SqlTime.utc(clock.instant())).update();
        client.get("/api/shop/jobs",403);
        var overview = client.get(ROOT + "/overview",200);
        assertThat(overview.get("days")).hasSize(7);
        assertThat(overview.at("/today/upi").asLong()).isEqualTo(5299);
        var detail = client.get(ROOT + "/shops/" + shopId(),200);
        assertThat(detail.get("collected").asLong()).isEqualTo(5299);
        assertThat(detail.get("prints").asLong()).isEqualTo(1);
        var activity = client.get(ROOT + "/activity?days=30",200);
        assertThat(activity.get("days")).hasSize(30);
        assertThat(activity.get("prints").toString()).contains("COLLECTED");
        var specific = client.get(ROOT + "/activity?days=1&shop=" + shopId(),200);
        assertThat(specific.get("shopName").asString()).isEqualTo(counter.shop().name());
        assertThat(specific.at("/days/0/upi").asLong()).isEqualTo(5299);
        assertThat(specific.at("/days/0/prints").asLong()).isOne();
        var other = shop("Another shop");
        var otherId = db.sql("SELECT id FROM shops WHERE slug=?").param(other.shop().slug()).query(String.class).single();
        var isolated = client.get(ROOT + "/activity?days=1&shop=" + otherId,200);
        assertThat(isolated.at("/days/0/upi").asLong()).isZero();
        assertThat(isolated.get("prints")).isEmpty();
        client.get(ROOT + "/activity?shop=" + uuid(),404);
        var shops = client.get(ROOT + "/shops?q=" + counter.shop().slug().toUpperCase(Locale.ROOT),200);
        assertThat(shops.get("items")).hasSize(1);
        assertThat(client.get(ROOT + "/shops?q=%25",200).get("total").asLong()).isZero();
        client.get(ROOT + "/shops?page=0",400);
        client.get(ROOT + "/activity?days=100",400);
        var members = client.get(ROOT + "/members?shop=" + shopId(),200);
        assertThat(members.get("items")).hasSize(1);
        var admins = client.get(ADMINS,200);
        assertThat(admins.get("items")).hasSize(1);
        var events = client.get(ROOT + "/events?q=first",200);
        assertThat(events.get("items")).hasSize(1);
        assertThat(client.get(ROOT + "/storage",200).at("/bytes/used").asLong()).isPositive();
        assertThat(client.get(ROOT + "/sources",200).get("sources")).hasSize(11);
        for (var report : List.of(overview,detail,activity,specific,isolated,shops,members,admins,events)) {
            assertThat(report.toString()).doesNotContain(PDF, "keep-private", job, admin.recovery(), admin.secret(),
                    SETUP_KEY, "uploadToken", "storage_key", "trackingToken");
        }
    }

    @Test
    void shopAndMemberControlsAreEnforcedOnExistingSessionsAndDrafts() throws Exception {
        var a = enroll();
        activate(a);
        var admin = a.client();
        var staff = staff();
        var staffRow = admin.get(ROOT + "/members?filter=staff&shop=" + shopId(),200).at("/items/0");
        String member = ROOT + "/members/" + staffRow.get("id").asString();
        String shop = ROOT + "/shops/" + shopId();
        admin.request("PUT", member, Map.of("blocked",true,"reason","Account review"),204);
        staff.get("/api/shop/jobs",403);
        owner.get("/api/shop/jobs",200);
        owner.request("DELETE","/api/shop/staff/" + staffRow.get("id").asString(),null,409);
        admin.request("PUT", member, Map.of("blocked",false,"reason","Restored"),204);
        staff.get("/api/shop/jobs",200);

        var files = Map.of("files", List.of(file(PNG)));
        String path = counter.front()+"/jobs";
        String draftKey = uuid();
        var draft = guest.post(path,files,draftKey,200);
        var pause = Map.of("suspended",false,"uploadsPaused",true,"quotaMB",1,"revision",0,"reason","Limit uploads");
        owner.request("PUT",shop,pause,403);
        admin.request("PUT",shop,pause,204);
        String only = "&q=" + counter.shop().slug();
        assertThat(admin.get(ROOT+"/shops?filter=open"+only,200).get("items")).isEmpty();
        assertThat(admin.get(ROOT+"/shops?filter=paused"+only,200).get("items")).hasSize(1);
        admin.request("PUT",shop,pause,409);
        owner.request("PUT","/api/shop",counter.shop(),200);
        guest.post(path,files,draftKey,409);
        guest.post(path,files,uuid(),409);
        guest.post("/api/public/jobs/" + draft.get("jobId").asString() + "/complete-upload",
                Map.of("uploadToken",draft.get("uploadToken").asString()),uuid(),409);
        assertThat(guest.get(counter.front(),200).get("uploadsPaused").asBoolean()).isTrue();
        guest.request("POST",counter.assets(),Map.of("purpose","FORM","file",file(PDF)),409);
        owner.request("POST",STAFF_ASSETS,Map.of("purpose","SCAN","file",file(PNG)),409);
        admin.request("PUT",shop,Map.of("suspended",true,"uploadsPaused",false,"revision",1,"reason","Review"),204);
        owner.get("/api/shop/jobs",403);
        staff.get("/api/shop/jobs",403);
        assertThat(owner.get("/api/session",200).at("/member/restriction").asString()).contains("suspended");
        guest.post(path,files,uuid(),409);
        admin.request("PUT",shop,Map.of("suspended",false,"uploadsPaused",false,"revision",2,"reason","Restored"),204);
        owner.get("/api/shop/jobs",200);
        guest.post(path,files,draftKey,200);
        assertThat(admin.get(ROOT+"/events?q=Restored",200).get("items")).hasSize(2);
        var scoped = admin.get(ROOT+"/events?shop=" + shopId(),200);
        assertThat(scoped.get("total").asInt()).isEqualTo(5);
        assertThat(scoped.get("items").toString()).contains("MEMBER_BLOCKED", "SHOP_SUSPENDED")
                .doesNotContain("FIRST_ADMIN");
        assertThat(admin.get(ROOT+"/events?shop=" + uuid(),200).get("items")).isEmpty();
    }

    @Test
    void globalIntakeAndStorageRequireFreshCodesAndKeepAdminAvailable() throws Exception {
        var a = enroll();
        activate(a);
        var admin = a.client();
        String settings = ROOT+"/settings";
        String storage = ROOT+"/storage";
        var update = Map.of("registrationEnabled",false,"maintenance",true,"revision",0,"code",next(a),
                "reason","Updates","maxFiles",5,"maxFileMB",20);
        admin.request("PUT",settings,update,204);
        assertThat(admin.get(settings,200).get("maintenance").asBoolean()).isTrue();
        var meter = admin.get(storage,200);
        assertThat(meter.get("maintenance").asBoolean()).isTrue();
        assertThat(meter.get("uploadsPaused").asBoolean()).isTrue();
        assertThat(meter.get("manualPause").asBoolean()).isFalse();
        assertThat(admin.get("/api/session",200).at("/member/intake/registrationOpen").asBoolean()).isFalse();
        var files = Map.of("files", List.of(file(PNG)));
        guest.post(counter.front()+"/jobs",files,uuid(),409);
        admin.request("POST","/api/shop",counter.shop(),409);
        admin.request("PUT",storage,Map.of("paused",true,"reason","Cost","code",update.get("code")),400);
        admin.request("PUT",settings,Map.of("maintenance",false,"registrationEnabled",false,"revision",1,
                "reason","Ready","code",next(a),"maxFiles",5,"maxFileMB",20),204);
        admin.request("POST","/api/shop",counter.shop(),409);
        guest.post(counter.front()+"/jobs",files,uuid(),200);
        admin.request("PUT",storage,Map.of("paused",true,"reason","Billing","code",next(a)),204);
        guest.post(counter.front()+"/jobs",files,uuid(),429);
        assertThat(admin.get(storage,200).get("manualPause").asBoolean()).isTrue();
        admin.request("PUT",storage,Map.of("paused",false,"reason","Resume","code",next(a)),204);
        admin.request("PUT",settings,Map.of("maintenance",false,"registrationEnabled",true,"revision",2,
                "reason","Resume","code",next(a),"maxFiles",5,"maxFileMB",20),204);
        assertThat(admin.get("/api/session",200).at("/member/intake/registrationOpen").asBoolean()).isTrue();
    }

    @Test
    void fileLimitsCoverPendingPrintsAndUploadsWithoutChangingShopPreferences() throws Exception {
        var a = enroll();
        activate(a);
        var admin = a.client();
        String path = counter.front() + "/jobs";
        var doublePrint = Map.of("files", List.of(file(PNG),file(PNG)));
        var draft = guest.post(path, doublePrint, uuid(), 200);
        String id = shopId();
        long initialBytes = reserved(id);
        var tooLarge = new me.chetqn.printdrop.entity.OrderFile(uuid(), PDF, 1048577, "application/pdf",
                1,1,"",me.chetqn.printdrop.entity.Shop.Paper.A4,
                me.chetqn.printdrop.entity.OrderFile.Color.BLACK_AND_WHITE,me.chetqn.printdrop.entity.OrderFile.Sides.SINGLE);
        var settings = ROOT + "/settings";
        var code = next(a);
        admin.request("PUT",settings,Map.of("registrationEnabled",true,"maintenance",false,"maxFiles",6,
                "maxFileMB",21,"revision",0,"code",code,"reason","Invalid limits"),400);
        admin.request("PUT",settings,Map.of("registrationEnabled",true,"maintenance",false,"maxFiles",1,
                "maxFileMB",1,"revision",0,"code",code,"reason","Limit intake"),204);
        var shop = guest.get(counter.front(),200);
        assertThat(shop.get("maxFiles").asInt()).isOne();
        assertThat(shop.get("maxFileMB").asInt()).isOne();
        var member = owner.get("/api/session",200).get("member");
        assertThat(member.at("/shop/maxFiles").asInt()).isEqualTo(5);
        assertThat(member.at("/shop/maxFileMB").asInt()).isEqualTo(20);
        assertThat(member.at("/intake/maxFileMB").asInt()).isOne();
        guest.post(path,doublePrint,uuid(),409);
        guest.post(path,Map.of("files",List.of(tooLarge)),uuid(),413);
        guest.post("/api/public/jobs/" + draft.get("jobId").asString() + "/complete-upload",
                Map.of("uploadToken",draft.get("uploadToken").asString()),uuid(),409);
        guest.request("POST",counter.assets(),Map.of("purpose","FORM","file",tooLarge),413);
        owner.request("POST",STAFF_ASSETS,Map.of("purpose","SCAN","file",tooLarge),413);
        assertThat(reserved(id)).isEqualTo(initialBytes);
        admin.request("PUT",settings,Map.of("registrationEnabled",true,"maintenance",false,"maxFiles",5,
                "maxFileMB",20,"revision",1,"code",next(a),"reason","Restore defaults"),204);
        assertThat(guest.get(counter.front(),200).get("maxFiles").asInt()).isEqualTo(5);
        guest.post(path,doublePrint,uuid(),200);
        assertThat(admin.get(ROOT+"/events?q=Limit%20intake",200).get("total").asLong()).isOne();
    }

    @Test
    void authRedirectIsFixedAndEnrollmentExpires() throws Exception {
        String authorization = guest.redirect(guest.redirect("/auth/login?admin=1"));
        String callback = issuer().authorize(authorization, uuid(), false);
        assertThat(guest.redirect(callback)).isEqualTo("/admin");
        guest.csrf = guest.get("/api/session",200).get("csrfToken").asString();
        var secret = guest.request("POST",ACCESS+"/start",Map.of(),200).get("secret").asString();
        at(clock.instant().plusSeconds(601));
        guest.request("POST",ACCESS+"/confirm",Map.of("code",otp(secret,clock.instant())),409);
        var a = enroll();
        invite(a);
        at(clock.instant().plusSeconds(601));
        a.client().request("POST",ACCESS+"/unlock",Map.of("code",next(a),"setupKey",SETUP_KEY),409);
    }

    @Test
    void failedAttemptsAreThrottledAcrossSessions() throws Exception {
        var a = enroll();
        activate(a);
        var second = new ApiClient(port);
        second.login(issuer(),a.id());
        String replay = otp(a.secret(),clock.instant());
        for (int i = 0; i < 5; i++) second.request("POST",ACCESS+"/unlock",Map.of("code",replay),400);
        a.client().request("POST",ACCESS+"/unlock", Map.of("code",next(a)),429);
        at(clock.instant().plusSeconds(301));
        second.request("POST",ACCESS+"/unlock",Map.of("code",next(a)),200);
    }

    @Test
    void competingFirstActivationsAndCrossRevocationLeaveExactlyOneAdmin() throws Exception {
        var a = enroll();
        var b = enroll();
        var otherSession = new ApiClient(port);
        otherSession.login(issuer(), a.id());
        invite(a);
        var activation = Map.of("code", next(a), "setupKey", SETUP_KEY);
        try (var tasks = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
            var one = tasks.submit(() -> a.client().send("POST", ACCESS + "/unlock", activation, Map.of()).statusCode());
            var two = tasks.submit(() -> otherSession.send("POST", ACCESS + "/unlock", activation, Map.of()).statusCode());
            assertThat(List.of(one.get(), two.get())).containsExactlyInAnyOrder(200,409);
            var winner = one.get()==200 ? a.client() : otherSession;
            winner.request("PUT",ADMINS,Map.of("accountId",b.id(),"code",next(a),"grant",true,"version",1),204);
            b.client().request("POST",ACCESS+"/unlock",Map.of("code",next(b)),200);
            var fromA = Map.of("accountId",b.id(),"grant",false,"version",2,"code",next(a));
            var fromB = Map.of("accountId",a.id(),"grant",false,"version",2,"code",otp(b.secret(), clock.instant()));
            var revokeB = tasks.submit(() -> winner.send("PUT",ADMINS,fromA,Map.of()).statusCode());
            var revokeA = tasks.submit(() -> b.client().send("PUT",ADMINS,fromB,Map.of()).statusCode());
            assertThat(List.of(revokeA.get(),revokeB.get())).containsExactlyInAnyOrder(204,403);
            assertThat(db.sql("SELECT COUNT(*) FROM admin_accounts WHERE admin_since IS NOT NULL")
                    .query(Integer.class).single()).isOne();
        }
    }

    @Test
    void parallelReservationsRespectShopQuotaAndCleanupRestoresCapacity(
            @org.springframework.beans.factory.annotation.Autowired me.chetqn.printdrop.service.CleanupService cleanup)
            throws Exception {
        var a = enroll();
        activate(a);
        String id = shopId();
        a.client().request("PUT",ROOT+"/shops/"+id,Map.of("suspended",false,"uploadsPaused",false,
                "quotaMB",1,"revision",0,"reason","Small shared counter"),204);
        var photos = List.of(file(JPG),file(JPG),file(JPG),file(JPG),file(JPG));
        var body = Map.of("files",photos);
        long bytes = photos.stream().mapToLong(me.chetqn.printdrop.entity.OrderFile::sizeBytes).sum();
        String path = counter.front()+"/jobs";
        try (var tasks = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
            var one = tasks.submit(() -> new ApiClient(port).send("POST",path,body,Map.of("Idempotency-Key",uuid())));
            var two = tasks.submit(() -> new ApiClient(port).send("POST",path,body,Map.of("Idempotency-Key",uuid())));
            assertThat(List.of(one.get().statusCode(),two.get().statusCode())).containsExactlyInAnyOrder(200,409);
        }
        assertThat(reserved(id)).isEqualTo(bytes);
        var claim = guestUpload(counter, me.chetqn.printdrop.entity.Asset.Purpose.FORM, PDF);
        assertThat(reserved(id)).isEqualTo(bytes+file(PDF).sizeBytes());
        assertThat(db.sql("SELECT COUNT(*) FROM print_jobs WHERE shop_id=?").param(id).query(Integer.class).single()).isOne();
        at(clock.instant().plusSeconds(3600));
        cleanup.run();
        attachments.clean();
        assertErased(claim);
        assertThat(reserved(id)).isZero();
        guest.post(path,body,uuid(),200);
        assertThat(reserved(id)).isEqualTo(bytes);
    }

    long reserved(String id) {
        return db.sql("SELECT reserved_bytes FROM shop_controls WHERE shop_id=?").param(id).query(Long.class).single();
    }
}
