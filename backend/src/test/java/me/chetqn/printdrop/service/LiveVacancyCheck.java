package me.chetqn.printdrop.service;

import java.time.Instant;
import me.chetqn.printdrop.entity.Vacancy.Source;
import me.chetqn.printdrop.repository.VacancyRepository.State;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

// Opt-in with ./mvnw -Dtest=LiveVacancyCheck test. Never uses a shop, private API or database.
class LiveVacancyCheck {
    @Test
    void checkPublicFormats() throws Exception {
        try (var client = new VacancyClient()) {
            for (var source : Source.values()) {
                var page = client.fetch(new State(source, 0, null, null, 0, null, null));
                var now = Instant.now();
                var active = page.notices().stream().filter(n -> !n.withdrawn() && n.closesAt() != null
                        && n.closesAt().isAfter(now)).toList();
                System.out.printf("%s %d recognised, %d unexpired, %d owner leads, %d public results%n",
                        source, page.notices().size(), active.size(), page.leads().size(), page.offers().size());
                assertThat(page.notices()).allMatch(n -> n.link().startsWith("https://") && n.apply().startsWith("https://"));
                if (source.official()) assertThat(page.notices()).isNotEmpty();
                if (source == Source.SCHOLAR_KHOJ) {
                    assertThat(page.offers()).isNotEmpty();
                    var sample = page.offers().getFirst();
                    var detail = client.details(sample).orElseThrow();
                    assertThat(detail.form().id()).isEqualTo(sample.form().id());
                    System.out.printf("Scholarship sample: %s, %d document hints%n",
                            detail.form().name(), detail.form().documents().size());
                }
            }
        }
    }
}
