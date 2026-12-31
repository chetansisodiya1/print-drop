package me.chetqn.printdrop.entity;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import com.fasterxml.jackson.annotation.JsonIgnore;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

public final class Form {
    private Form() {}

    public enum Kind { VACANCY, SCHOLARSHIP, SERVICE }
    public enum Region {
        CENTRAL("All India"), AN("Andaman and Nicobar Islands"), AP("Andhra Pradesh"), AR("Arunachal Pradesh"),
        AS("Assam"), BR("Bihar"), CH("Chandigarh"), CG("Chhattisgarh"),
        DN("Dadra and Nagar Haveli and Daman and Diu"), DL("Delhi"), GA("Goa"), GJ("Gujarat"), HR("Haryana"),
        HP("Himachal Pradesh"), JK("Jammu and Kashmir"), JH("Jharkhand"), KA("Karnataka"), KL("Kerala"),
        LA("Ladakh"), LD("Lakshadweep"), MP("Madhya Pradesh"), MH("Maharashtra"), MN("Manipur"),
        ML("Meghalaya"), MZ("Mizoram"), NL("Nagaland"), OD("Odisha"), PY("Puducherry"), PB("Punjab"),
        RJ("Rajasthan"), SK("Sikkim"), TN("Tamil Nadu"), TS("Telangana"), TR("Tripura"), UP("Uttar Pradesh"),
        UK("Uttarakhand"), WB("West Bengal"), OTHER("See notice");

        public final String label;
        Region(String label) { this.label = label; }
    }
    // Only these question types may be added, including by a shop owner.
    public enum Key { DOB, QUALIFICATION, CATEGORY, STATE, DISTRICT, PHONE, EMAIL, CENTRE,
                      ADDRESS, PARENT, GENDER, APPLICATION_TYPE, COURSE, DISABILITY, RESIDENCY, VEHICLE }
    public enum Need { REQUIRED, OPTIONAL, VERIFY }
    public enum Format { JPG, PNG, PDF }
    public enum Window { UPCOMING, OPEN, CLOSED, INFORMATION }
    public record Condition(@NotNull Key field, @NotBlank @Size(max=80) String value) {
        public boolean matches(Map<Key,String> answers) {
            return value.equals(answers.get(field));
        }
    }
    public record Question(@NotNull Key key, boolean required, @NotNull @Size(max=24)
                           List<@NotBlank @Size(max=80) String> choices, @Valid Condition when) {}
    public record Document(@NotNull @Pattern(regexp="[a-z][a-z0-9-]{0,47}") String slot,
                           @NotBlank @Size(max=110) String label, @NotNull Need need,
                           @NotNull @Size(max=3) List<@NotNull Format> formats,
                           @Min(1) @Max(20480) Integer maxKB, @Size(max=280) String hint,
                           @Valid Condition when, @Size(max=800) String templateUrl) {}
    public record Definition(@NotNull @Pattern(regexp="[a-z][a-z0-9-]{1,69}") String id,
                             @NotNull Kind kind, @NotNull Region region,
                             @NotBlank @Size(max=120) String name,
                             @NotBlank @Size(max=120) String department,
                             @Size(max=100) String post, @Size(max=100) String noticeNumber,
                             @NotBlank @Size(max=500) String qualification,
                             @NotBlank @Size(max=1000) String instructions,
                             @NotBlank @Size(max=800) String source,
                             @NotBlank @Size(max=800) String apply,
                             @NotNull LocalDate verifiedOn, Instant opensAt, Instant closesAt,
                             boolean informationOnly, @Min(0) @Max(100000000) Long portalFee,
                             @NotBlank @Size(max=250) String feesNote,
                             @NotNull @Size(max=16) List<@Valid @NotNull Question> fields,
                             @NotNull @Size(max=16) List<@Valid @NotNull Document> documents) {
        public Window window(Instant now) {
            if (closesAt != null && !now.isBefore(closesAt)) return Window.CLOSED;
            if (opensAt != null && now.isBefore(opensAt)) return Window.UPCOMING;
            return informationOnly ? Window.INFORMATION : Window.OPEN;
        }
    }
    public record Listing(Definition form, String version, Window window, boolean published, boolean shopManaged,
                          String automaticSource, boolean paused, boolean followsDates, Vacancy.Attribution attribution) {}
    public record Publish(@Valid @NotNull Definition form, boolean published, @Size(max=64) String version) {}
    public record Catalogue(List<Listing> entries, long formFee, long pricingVersion, Vacancy.Updates updates) {}
    // The search index never includes documents, instructions or a customer's search terms.
    public record Card(String id, Kind kind, Region region, String name, String post, String department,
                       String reference, String qualification, String publisher, List<Region> areas,
                       List<String> levels, Instant opensAt, Instant closesAt, Window window,
                       boolean paused, boolean checklist, boolean informationOnly, String citation, boolean paper,
                       Integer posts) {}
    public record Directory(List<Card> entries, boolean refreshing, boolean partial, @JsonIgnore String etag) {}
    public record Page(Listing listing, long formFee, long pricingVersion) {}
}
