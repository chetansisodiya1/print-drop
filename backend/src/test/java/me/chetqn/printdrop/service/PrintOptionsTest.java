package me.chetqn.printdrop.service;

import java.util.List;

import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.entity.Shop;
import me.chetqn.printdrop.exception.ApiException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class PrintOptionsTest {
    @ParameterizedTest
    @ValueSource(strings = {"1", "3, 1-2", " 5 – 8 , 2 , 1 ", "9,1,7", "2-2,4-7,1"})
    void preservesNonOverlappingRangesInCustomerOrder(String range) {
        assertThatCode(() -> PrintOptions.validateRange(range, 9)).doesNotThrowAnyException();
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "01", "10", "-1", "2-", "3-2", "1-3,2-4", "1,1", "5,1-8", "4-8,7",
            "1-3,3", "2,", ",2", "3,,5", "1.5", "4:6", "9999999999999999999", "1-9999999999", " "})
    void rejectsInvalidOrOverlappingRanges(String range) {
        assertThatThrownBy(() -> PrintOptions.validateRange(range, 9)).isInstanceOf(ApiException.class);
    }

    @Test
    void checksShopFlagsIndependently() {
        var file = new OrderFile("doc", "form.pdf", 200, "application/pdf", 3, 2, "2,1",
                Shop.Paper.A4, OrderFile.Color.COLOUR, OrderFile.Sides.DOUBLE);
        assertThatThrownBy(() -> PrintOptions.validate(shop(true, false), List.of(file)))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> PrintOptions.validate(shop(false, true), List.of(file)))
                .isInstanceOf(ApiException.class);
        assertThatCode(() -> PrintOptions.validate(shop(true, true), List.of(file))).doesNotThrowAnyException();
    }

    private Shop shop(boolean colour, boolean duplex) {
        return new Shop("counter", "Counter", "Market", true, List.of(Shop.Paper.A4), colour, duplex, 1, 20);
    }
}
