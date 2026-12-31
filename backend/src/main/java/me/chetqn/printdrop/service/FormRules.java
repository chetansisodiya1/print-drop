package me.chetqn.printdrop.service;

import java.net.URI;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.*;
import me.chetqn.printdrop.entity.Form.*;
import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.exception.ApiException;

final class FormRules {
    static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");

    private FormRules() {}

    static void definition(Definition form, Instant now) {
        if (!official(form.source()) || !official(form.apply())) {
            throw ApiException.invalid("Use HTTPS links to the official instructions and application portal.");
        }
        if (form.verifiedOn().isAfter(LocalDate.ofInstant(now, INDIA))) {
            throw ApiException.invalid("The verification date cannot be in the future.");
        }
        if (form.opensAt() != null && form.closesAt() != null && !form.opensAt().isBefore(form.closesAt())) {
            throw ApiException.invalid("The closing time must follow the opening time.");
        }
        if (form.kind() == Kind.VACANCY) {
            boolean pending = form.id().startsWith("auto-") && form.informationOnly() && form.documents().isEmpty();
            if ((form.closesAt() == null && !(pending && (form.id().startsWith("auto-mppsc-")
                    || form.id().startsWith("auto-upsc-ad-")))) || (!pending &&
                    (blank(form.post()) || blank(form.noticeNumber()) || form.opensAt() == null))) {
                throw ApiException.invalid("Add the post, notification number and application dates.");
            }
            if (!form.informationOnly() && form.documents().stream().noneMatch(doc -> doc.need() != Need.VERIFY)) {
                throw ApiException.invalid("Confirm a document checklist before enabling vacancy requests.");
            }
        }
        if (form.kind() == Kind.SCHOLARSHIP && !form.informationOnly()
                && form.documents().stream().noneMatch(doc -> doc.need() != Need.VERIFY)) {
            throw ApiException.invalid("Confirm the scholarship checklist before accepting documents.");
        }
        var fields = new EnumMap<Key,Question>(Key.class);
        for (var question : form.fields()) {
            condition(question.when(),fields);
            if (fields.put(question.key(),question) != null ||
                    question.choices().stream().distinct().count() != question.choices().size()) {
                throw ApiException.invalid("Use each question and each choice only once.");
            }
        }
        var slots = new HashSet<String>();
        for (var doc : form.documents()) {
            if (doc.templateUrl() != null && !official(doc.templateUrl())) {
                throw ApiException.invalid("Use an official HTTPS link for a blank form.");
            }
            if (!slots.add(doc.slot()) || (doc.need() != Need.VERIFY && doc.formats().isEmpty())) {
                throw ApiException.invalid("Each upload needs a unique label and a file format.");
            }
            condition(doc.when(),fields);
        }
    }

    static boolean official(String link) {
        if (link == null || link.length() > 800) return false;
        try {
            var uri = URI.create(link);
            var host = uri.getHost() == null ? null : uri.getHost().toLowerCase(Locale.ROOT);
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getUserInfo() == null && uri.getPort() == -1
                    && host != null && (host.endsWith(".gov.in") || host.endsWith(".nic.in")
                    || host.equals("tinpan.proteantech.in") || host.endsWith(".bank.in")
                    || host.equals("www.onlineservices.nsdl.com") || host.equals("udyamregistration.gov.in"));
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    private static void condition(Condition rule, Map<Key,Question> earlier) {
        if (rule == null) return;
        var question = earlier.get(rule.field());
        if (question == null || !question.choices().contains(rule.value())) {
            throw ApiException.invalid("Choose a condition from an earlier question’s choices.");
        }
    }

    static String name(String name) {
        if (blank(name) || name.codePoints().anyMatch(Character::isISOControl)) {
            throw ApiException.invalid("Enter the applicant’s name.");
        }
        return name.strip();
    }

    static void answers(Definition form, Map<Key,String> answers, Instant now) {
        var extra = new HashSet<>(answers.keySet());
        for (var question : form.fields()) {
            if (question.when() != null && !question.when().matches(answers)) continue;
            var key = question.key();
            String value = answers.get(key);
            extra.remove(key);
            if (value == null && !question.required()) continue;
            if (blank(value) || (!question.choices().isEmpty() && !question.choices().contains(value))) {
                throw ApiException.invalid("Check the response for " + key + ".");
            }
            switch (key) {
                case PHONE -> {
                    if (!value.matches("[6-9][0-9]{9}")) throw ApiException.invalid("Check the mobile number.");
                }
                case EMAIL -> {
                    if (!value.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) throw ApiException.invalid("Check the email.");
                }
                case DOB -> {
                    try {
                        var dob = LocalDate.parse(value);
                        if (dob.getYear() < 1900 || dob.isAfter(LocalDate.ofInstant(now,INDIA))) {
                            throw ApiException.invalid("Check the date of birth.");
                        }
                    } catch (DateTimeParseException ex) {
                        throw ApiException.invalid("Enter a valid date of birth.");
                    }
                }
                default -> { }
            }
        }
        if (!extra.isEmpty()) throw ApiException.invalid("Send only answers requested by this form.");
    }

    static Map<String,Document> documents(Definition form, Map<Key,String> answers, Set<String> supplied) {
        var docs = new LinkedHashMap<String,Document>();
        for (var doc : form.documents()) {
            if (doc.need() == Need.VERIFY || (doc.when() != null && !doc.when().matches(answers))) continue;
            if (doc.need() == Need.REQUIRED && !supplied.contains(doc.slot())) {
                throw ApiException.invalid("Attach " + doc.label() + ".");
            }
            docs.put(doc.slot(),doc);
        }
        if (!docs.keySet().containsAll(supplied)) throw ApiException.invalid("Remove documents outside the checklist.");
        return docs;
    }

    static void checkFile(Document doc, OrderFile file) {
        var format = switch (file.contentType()) {
            case "image/jpeg" -> Format.JPG;
            case "image/png" -> Format.PNG;
            case "application/pdf" -> Format.PDF;
            default -> throw ApiException.invalid("Unknown file format.");
        };
        if (!doc.formats().contains(format) || (doc.maxKB() != null && file.sizeBytes() > doc.maxKB() * 1024L)) {
            throw ApiException.invalid("Check the file size and format for " + doc.label() + ".");
        }
    }

    static boolean blank(String value) { return value == null || value.isBlank(); }
}
