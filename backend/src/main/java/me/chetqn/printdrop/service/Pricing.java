package me.chetqn.printdrop.service;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.entity.Price.*;
import me.chetqn.printdrop.entity.Shop;
import me.chetqn.printdrop.exception.ApiException;

public final class Pricing {
    private Pricing() {}

    public static void validate(Card card, Shop shop) {
        Set<String> tiers = new HashSet<>();
        for (var rate : card.rates()) {
            if (!tiers.add(rate.paper() + "/" + rate.color() + "/" + rate.sides() + "/" + rate.fromCopies())) {
                throw ApiException.invalid("Each print rate needs a unique starting copy count.");
            }
        }
        if (card.extras().stream().map(Extra::service).distinct().count() != card.extras().size()) {
            throw ApiException.invalid("Choose each extra service only once.");
        }
        if (card.rates().isEmpty()) {
            if (!card.extras().isEmpty() || card.urgentFee() != null) {
                throw ApiException.invalid("Set print rates before enabling add-ons or urgent orders.");
            }
            return;
        }
        for (var size : shop.sizes()) {
            for (var color : OrderFile.Color.values()) {
                if (!shop.colour() && color == OrderFile.Color.COLOUR) continue;
                for (var sides : OrderFile.Sides.values()) {
                    if (!shop.duplex() && sides == OrderFile.Sides.DOUBLE) continue;
                    if (!tiers.contains(size + "/" + color + "/" + sides + "/1")) {
                        throw ApiException.invalid("Set a starting rate for every enabled paper, colour and side combination.");
                    }
                }
            }
        }
    }

    public static Estimate calculate(Card card, List<OrderFile> files, Options options) {
        var lines = new ArrayList<Line>();
        var ids = files.stream().map(OrderFile::id).toList();
        if (!ids.containsAll(options.extras().keySet())) throw ApiException.invalid("Unknown document for extras.");
        boolean priced = !card.rates().isEmpty();
        for (int i = 0; i < files.size(); i++) {
            var f = files.get(i);
            var extras = options.extras().getOrDefault(f.id(), List.of());
            if (extras.stream().distinct().count() != extras.size()
                    || !card.extras().stream().map(Extra::service).toList().containsAll(extras)) {
                throw ApiException.invalid("Check available extra services.");
            }
            var rate = card.rates().stream().filter(r -> r.paper() == f.paperSize() && r.color() == f.colorMode()
                    && r.sides() == f.sides() && r.fromCopies() <= f.copies())
                    .max(Comparator.comparingInt(Rate::fromCopies)).orElse(null);
            if (priced && rate == null) throw ApiException.conflict("The shop needs to update its rates for this option.");
            boolean sheets = rate != null && rate.basis() == Basis.SHEET;
            long pages = f.pageRange().isEmpty() ? f.pageCount() : Arrays.stream(f.pageRange().split(","))
                    .mapToLong(token -> {
                        String[] edge = token.strip().split("[-–]");
                        return edge.length == 1 ? 1 : Long.parseLong(edge[1].strip()) - Long.parseLong(edge[0].strip()) + 1;
                    }).sum();
            long units = (sheets && f.sides() == OrderFile.Sides.DOUBLE ? (pages + 1) / 2 : pages) * f.copies();
            String prefix = "Document " + (i + 1) + " · ";
            lines.add(line("print-" + i, List.of(f.id()), prefix + (sheets ? "sheets" : "pages"),
                    units, rate == null ? 0 : rate.price()));
            for (var extra : card.extras()) {
                if (!extras.contains(extra.service()) || extra.unit() == Unit.ORDER) continue;
                lines.add(line(extra.service() + "-" + i, List.of(f.id()), prefix + label(extra.service()),
                        extra.unit() == Unit.COPY ? f.copies() : 1, extra.price()));
            }
        }
        for (var extra : card.extras()) {
            if (extra.unit() != Unit.ORDER) continue;
            var selected = ids.stream().filter(id -> options.extras().getOrDefault(id, List.of()).contains(extra.service())).toList();
            if (!selected.isEmpty()) {
                lines.add(line(extra.service().name(), selected, label(extra.service()) + " · order", 1, extra.price()));
            }
        }
        if (options.urgent()) {
            if (card.urgentFee() == null) throw ApiException.invalid("Urgent service is unavailable.");
            lines.add(line("urgent", ids, "Urgent service", 1, card.urgentFee()));
        }
        return total(lines, priced);
    }

    private static String label(Service service) {
        return switch (service) {
            case SPIRAL -> "Spiral binding";
            case STAPLE -> "Stapling";
            case LAMINATION -> "Lamination";
        };
    }

    private static Line line(String id, List<String> ids, String label, long units, long price) {
        if (units < 1 || units > 10_000_000) throw ApiException.invalid("Check the print quantity.");
        return new Line(id, ids, label, (int) units, price, units * price, true, null);
    }

    private static Estimate total(List<Line> lines, boolean priced) {
        long sum = lines.stream().mapToLong(Line::amount).sum();
        if (sum > 1_000_000_000L) throw ApiException.invalid("Check the amount and units.");
        return new Estimate(List.copyOf(lines), sum, priced);
    }

    public static Estimate revise(Estimate original, Review review) {
        if (review.edits().stream().map(Edit::id).distinct().count() != review.edits().size()) {
            throw ApiException.invalid("Choose each line only once.");
        }
        Map<String,Edit> changes = review.edits().stream().collect(Collectors.toMap(Edit::id, Function.identity()));
        var rejected = new HashSet<String>();
        var result = new ArrayList<Line>();
        for (var line : original.lines()) {
            var edit = changes.remove(line.id());
            boolean base = line.id().startsWith("print-");
            boolean parentMissing = !base && rejected.containsAll(line.files());
            boolean available = !parentMissing && (edit == null || edit.available());
            long amount = available ? (edit == null ? line.amount() : edit.amount()) : 0;
            if (!available && base) rejected.addAll(line.files());
            String reason = edit == null || edit.reason() == null ? "" : edit.reason().strip();
            if (parentMissing) reason = "Document unavailable";
            if (!available && reason.isEmpty()) throw ApiException.invalid("Explain each unavailable item.");
            if (available && amount == line.amount()) reason = "";
            result.add(new Line(line.id(), line.files(), line.label(), line.quantity(), line.unitPrice(), amount,
                    available, reason.isEmpty() ? null : reason));
        }
        if (!changes.isEmpty()) throw ApiException.invalid("Unknown line item.");
        if (result.stream().noneMatch(line -> line.available() && line.id().startsWith("print-"))) {
            throw ApiException.invalid("Reject the entire order if no document can be printed.");
        }
        if (!result.equals(original.lines()) && (review.reason() == null || review.reason().isBlank())) {
            throw ApiException.invalid("Add a reason for the revised order.");
        }
        return total(result, original.priced() || !result.equals(original.lines()));
    }
}
