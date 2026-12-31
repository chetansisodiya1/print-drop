package me.chetqn.printdrop.config;

import java.time.LocalDate;
import java.time.YearMonth;

import org.springframework.boot.context.properties.ConfigurationProperties;

// A shared account can give PrintDrop a smaller budget than the Standard free allowance.
@ConfigurationProperties("printdrop.limits")
public record StorageLimits(long bytes, long classA, long classB, int billingDay,
                            boolean uploadsPaused, String adminSubject) {
    public StorageLimits {
        if (bytes < 10 || bytes > 10_000_000_000L || classA < 10 || classA > 1_000_000L
                || classB < 10 || classB > 10_000_000L) {
            throw new IllegalArgumentException("Storage budgets must be between 10 and the R2 Standard free allowance");
        }
        if (billingDay < 1 || billingDay > 31) {
            throw new IllegalArgumentException("PRINTDROP_BILLING_DAY must be between 1 and 31");
        }
    }

    public LocalDate periodStart(LocalDate today) {
        var month = YearMonth.from(today);
        var start = boundary(month);
        return start.isAfter(today) ? boundary(month.minusMonths(1)) : start;
    }

    public LocalDate nextPeriod(LocalDate start) {
        return boundary(YearMonth.from(start).plusMonths(1));
    }

    private LocalDate boundary(YearMonth month) {
        return month.atDay(Math.min(month.lengthOfMonth(), billingDay));
    }
}
