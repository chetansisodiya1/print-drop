package me.chetqn.printdrop.entity;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record OrderFile(
        @NotNull @Pattern(regexp = "[A-Za-z0-9_-]{1,96}") String id,
        @NotBlank @Size(max = 255) @Pattern(regexp = "[^/\\\\\\p{Cc}\\p{Cf}]+") String name,
        @Min(1) long sizeBytes,
        @NotNull @Pattern(regexp = "application/pdf|image/jpeg|image/png") String contentType,
        @Min(1) int pageCount,
        @Min(1) @Max(99) int copies,
        @NotNull @Size(max = 200) String pageRange,
        @NotNull Shop.Paper paperSize,
        @NotNull Color colorMode,
        @NotNull Sides sides) {

    public enum Color { BLACK_AND_WHITE, COLOUR }
    public enum Sides { SINGLE, DOUBLE }

    public boolean pdf() { return "application/pdf".equals(contentType); }

    public record Stored(String key, OrderFile file) {}
}
