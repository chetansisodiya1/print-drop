package me.chetqn.printdrop.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static me.chetqn.printdrop.entity.OrderFile.Color.COLOUR;
import static me.chetqn.printdrop.entity.OrderFile.Sides.DOUBLE;
import static me.chetqn.printdrop.entity.Shop.Paper.A4;

import java.util.List;
import java.util.Map;
import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.entity.Price.*;
import me.chetqn.printdrop.exception.ApiException;
import org.junit.jupiter.api.Test;

class PricingTest {
    @Test
    void duplexTiersRoundEachCopyAndShareOrderExtras() {
        var a = new OrderFile("a","A.pdf",120,"application/pdf",9,3,"5,1-2",A4,COLOUR,DOUBLE);
        var b = new OrderFile("b","B.pdf",120,"application/pdf",2,1,"",A4,COLOUR,DOUBLE);
        var card = new Card(List.of(new Rate(A4,COLOUR,DOUBLE,Basis.PAGE,1,400),
                new Rate(A4,COLOUR,DOUBLE,Basis.SHEET,3,350)),
                List.of(new Extra(Service.STAPLE,Unit.COPY,50),new Extra(Service.LAMINATION,Unit.ORDER,1000)),100L,0);
        var options = new Options(1,true,Map.of("a",List.of(Service.STAPLE,Service.LAMINATION),
                "b",List.of(Service.LAMINATION)),null);
        var estimate = Pricing.calculate(card,List.of(a,b),options);
        assertThat(estimate.lines()).extracting(Line::amount).containsExactly(2100L,150L,800L,1000L,100L);
        assertThat(estimate.total()).isEqualTo(4150);
        assertThatThrownBy(() -> Pricing.revise(estimate,
                new Review(List.of(new Edit("print-0",true,1L,null)),null))).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> Pricing.revise(estimate,new Review(List.of(
                new Edit("print-0",false,0L,"Unavailable"),new Edit("print-1",false,0L,"Unavailable")),
                "No capacity"))).isInstanceOf(ApiException.class);
    }
}
