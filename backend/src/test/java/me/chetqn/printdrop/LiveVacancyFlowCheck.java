package me.chetqn.printdrop;

import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import me.chetqn.printdrop.repository.VacancyRepository;
import me.chetqn.printdrop.service.VacancyFeed;
import org.junit.jupiter.api.AutoClose;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

// Opt-in live smoke test with disposable services. No production shop or bucket is involved.
class LiveVacancyFlowCheck extends FeatureFixtures {
    @AutoClose static final TestServices SERVICES = new TestServices();
    @DynamicPropertySource
    static void configureServices(DynamicPropertyRegistry props) {
        SERVICES.configure(props);
        props.add("printdrop.vacancies.enabled", () -> "true");
    }
    @Override TestIssuer issuer() { return SERVICES.issuer; }

    @Test
    void liveCatalogue(@Autowired VacancyFeed feed, @Autowired VacancyRepository repository) throws Exception {
        var path = counter.front() + "/forms";
        var original = guest.get(path, 200).get("entries");
        // Let the actual scheduler perform the first refresh without a dashboard request.
        await().atMost(Duration.ofMinutes(2)).pollInterval(Duration.ofSeconds(1)).until(
                () -> repository.states().stream().allMatch(s -> s.nextCheck() != null || repository.stopped(s.source()) != null));
        var first = repository.states();
        for (var state : first) {
            var snapshot = repository.read(state);
            System.out.printf("%s %d notices, %d offers, %d owner leads, failures %d, stop %s%n",
                    state.source(), snapshot.items().size(), snapshot.offers().size(), snapshot.leads().size(),
                    state.failures(), repository.stopped(state.source()));
        }
        assertThat(first).allMatch(state -> state.checkedAt() != null && state.failures() == 0
                && repository.stopped(state.source()) == null);
        var response = guest.get(path, 200);
        var entries = response.get("entries");
        assertThat(entries.size()).isGreaterThanOrEqualTo(original.size());
        var ids = new HashSet<String>();
        int reviewed = 0;
        for (var item : entries) {
            String id = item.at("/form/id").asString();
            assertThat(ids.add(id)).isTrue();
            if (!id.startsWith("auto-")) continue;
            if (item.at("/form/documents").isEmpty()) assertThat(item.at("/form/informationOnly").asBoolean()).isTrue();
            else reviewed++;
        }
        assertThat(response.toString()).doesNotContain("sarkarimap.org");
        var directory = guest.get(path + "/search", 200);
        var results = directory.path("entries").values();
        assertThat(results.stream().map(card -> card.get("id").asString())).doesNotHaveDuplicates();
        assertThat(results).allMatch(card -> card.path("kind").asString().matches("VACANCY|SCHOLARSHIP"));
        assertThat(directory.toString()).doesNotContain("sarkarimap.org", "indgovtjobs.in", "\"documents\":");
        assertThat(directory.get("partial").asBoolean()).isFalse();
        assertThat(directory.get("refreshing").asBoolean()).isFalse();
        assertThat(directory.toString().length()).isLessThan(response.toString().length());
        var compressed = guest.compressed(path + "/search");
        assertThat(compressed.headers().firstValue("Content-Encoding")).contains("gzip");
        var cached = guest.send("GET", path + "/search", null, java.util.Map.of("Accept-Encoding", "gzip",
                "If-None-Match", compressed.headers().firstValue("ETag").orElseThrow()));
        assertThat(cached.statusCode()).isEqualTo(304);
        assertThat(cached.body()).isEmpty();
        System.out.printf("Search transfer: %d gzip bytes vs %d original bytes%n", compressed.body().length,
                response.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8).length);
        var sample = results.stream().filter(card -> card.path("id").asString().startsWith("auto-sk-")).findFirst().orElseThrow();
        var detail = guest.get(path + "/listing/" + sample.get("id").asString(), 200).get("listing");
        assertThat(detail.at("/form/source")).isEqualTo(sample.get("citation"));
        assertThat(detail.at("/form/informationOnly").asBoolean()).isTrue();
        System.out.printf("Selected scholarship: %s, %d checklist hints%n",
                detail.at("/form/name").asString(), detail.at("/form/documents").size());
        System.out.printf("Search directory: %d results, %d scholarships, %d characters vs %d full%n",
                results.size(), results.stream().filter(c -> c.path("kind").asString().equals("SCHOLARSHIP")).count(),
                directory.toString().length(), response.toString().length());
        assertThat(entries.values().stream().filter(row ->
                row.at("/form/source").asString().endsWith("RuleBooks/293")).count()).isEqualTo(5);
        feed.tick();
        assertThat(repository.states()).isEqualTo(first);
        var vacancies = entries.values().stream().filter(i -> i.at("/form/kind").asString().equals("VACANCY")).toList();
        System.out.printf("Public catalogue: %d base, %d after refresh, %d new with reviewed checklists, %d vacancy listings%n",
                original.size(), entries.size(), reviewed, vacancies.size());
        vacancies.stream().collect(java.util.stream.Collectors.groupingBy(i -> i.get("window").asString(),
                java.util.stream.Collectors.counting())).forEach((k, v) -> System.out.println(k + " " + v));
        at(Instant.now().plus(Duration.ofMinutes(61)));
        feed.tick();
        var second = repository.states();
        assertThat(second).allMatch(s -> s.failures() == 0 && s.checkedAt() != null && s.checkedAt().isAfter(start)
                && repository.stopped(s.source()) == null);
        var current = guest.get(path, 200).get("entries");
        assertThat(current.values().stream().map(i -> i.at("/form/id").asString())).doesNotHaveDuplicates();
        if (first.stream().map(s -> s.revision()).toList().equals(second.stream().map(s -> s.revision()).toList())) {
            assertThat(current.values().stream().map(i -> i.get("form")))
                    .containsExactlyElementsOf(entries.values().stream().map(i -> i.get("form")).toList());
        }
    }
}
