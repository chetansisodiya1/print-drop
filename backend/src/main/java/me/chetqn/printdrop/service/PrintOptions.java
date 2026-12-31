package me.chetqn.printdrop.service;

import java.util.HashSet;
import java.util.List;
import java.util.TreeMap;
import java.util.regex.Pattern;

import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.entity.Shop;
import me.chetqn.printdrop.exception.ApiException;

final class PrintOptions {
    private static final Pattern RANGE = Pattern.compile("([1-9][0-9]{0,9})(?:\\s*[-–]\\s*([1-9][0-9]{0,9}))?");

    private PrintOptions() {}

    static void validate(Shop shop, List<OrderFile> files) {
        if (!shop.open()) throw ApiException.conflict("This shop has paused new orders.");
        if (files.size() > shop.maxFiles()) throw ApiException.conflict("Check the shop’s file limit.");
        var ids = new HashSet<String>();
        for (OrderFile file : files) {
            if (!ids.add(file.id())) throw ApiException.invalid("Each file needs a different ID.");
            if (file.sizeBytes() > shop.maxFileMB() * 1024L * 1024) throw ApiException.large();
            if (!shop.sizes().contains(file.paperSize())
                    || (!shop.colour() && file.colorMode() == OrderFile.Color.COLOUR)
                    || (!shop.duplex() && file.sides() == OrderFile.Sides.DOUBLE)) {
                throw ApiException.conflict("The shop’s print options have changed. Check your selections.");
            }
            if (!file.pdf() && (file.pageCount() != 1 || !file.pageRange().isEmpty())) {
                throw ApiException.invalid("Each photo is one page and has no page range.");
            }
            if (!file.pageRange().isEmpty()) validateRange(file.pageRange(), file.pageCount());
        }
    }

    // Check overlap without expanding page numbers or changing the customer's print order.
    static void validateRange(String input, int pages) {
        var ranges = new TreeMap<Long, Long>();
        for (String token : input.split(",", -1)) {
            var match = RANGE.matcher(token.strip());
            if (!match.matches()) throw ApiException.invalid("Check your page range.");
            long start = Long.parseLong(match.group(1));
            long end = match.group(2) == null ? start : Long.parseLong(match.group(2));
            if (start > end || end > pages) throw ApiException.invalid("Choose pages within this document.");
            var previous = ranges.floorEntry(end);
            if (previous != null && previous.getValue() >= start) {
                throw ApiException.invalid("Choose each page only once. Use copies for extra sets.");
            }
            ranges.put(start, end);
        }
    }
}
