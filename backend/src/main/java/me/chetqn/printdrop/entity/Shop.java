package me.chetqn.printdrop.entity;

import java.util.List;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record Shop(
        @NotNull @Size(max = 55) @Pattern(regexp = "[a-z0-9]+(?:-[a-z0-9]+)*") String slug,
        @NotBlank @Size(max = 55) @Pattern(regexp = "[^\\p{Cc}]+") String name,
        @NotBlank @Size(max = 130) @Pattern(regexp = "[^\\p{Cc}]+") String address,
        @NotNull Boolean open,
        @NotNull @Size(min = 1, max = 4) List<@NotNull Paper> sizes,
        @NotNull Boolean colour,
        @NotNull Boolean duplex,
        @Min(1) @Max(5) int maxFiles,
        @Min(1) @Max(20) int maxFileMB) {

    public enum Paper { A4, A3, A5, Letter }
    public enum Role { OWNER, STAFF }

    public record Intake(boolean registrationOpen, int maxFiles, int maxFileMB) {}
    public record Membership(String id, String shopId, Role role, Shop shop, String restriction, Intake intake) {}
}
