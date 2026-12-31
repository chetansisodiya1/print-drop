package me.chetqn.printdrop.repository;

import java.util.Arrays;
import me.chetqn.printdrop.entity.Vacancy.Source;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.mysql.MySQLContainer;

import static org.assertj.core.api.Assertions.assertThat;

class OpportunityMigrationIT {
    @Test
    void upgradeDropsOnlyThePublicFeedCacheAndPreservesReviewedAndSubmittedEditions() {
        try (var mysql = new MySQLContainer("mysql:9.7.0")) {
            mysql.start();
            var url = mysql.getJdbcUrl();
            var source = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?")
                    + "allowPublicKeyRetrieval=true&connectionTimeZone=UTC", mysql.getUsername(), mysql.getPassword());
            Flyway.configure().dataSource(source).target("5").load().migrate();
            var db = JdbcClient.create(source);
            db.sql("UPDATE vacancy_sources SET snapshot=JSON_OBJECT('items', JSON_ARRAY('old')), revision=7").update();
            db.sql("""
                INSERT INTO shops VALUES ('shop','shop','Shop','Counter',1,'A4',1,1,5,20,NOW()),
                                         ('other','other','Second','Counter',1,'A4',1,1,5,20,NOW())
                """).update();
            db.sql("""
                INSERT INTO shop_forms(shop_id, form_id, definition, published, follow_dates)
                VALUES ('shop','auto-mp-500',JSON_OBJECT('name','Reviewed post'),1,1),
                       ('shop','mp-mmvy',JSON_OBJECT('id','mp-mmvy','kind','SERVICE','name','Medhavi shop copy'),0,0),
                       ('other','mp-mmvy',JSON_OBJECT('id','mp-mmvy','kind','SERVICE',
                            'documents',JSON_ARRAY(JSON_OBJECT('slot','marks','label','Class 12 certificate')),
                            'closesAt','2027-01-01T13:30:00Z'),1,0),
                       ('shop','mp-income',JSON_OBJECT('id','mp-income','kind','SERVICE'),1,0)
                """).update();
            db.sql("""
                INSERT INTO form_applications(id,shop_id,code,form_id,definition,request_hash,tracking_hash,
                    status,fees,events,created_at,changed_at,cleanup_at)
                VALUES ('application','shop','A1','mp-mmvy',JSON_OBJECT('name','Original post','kind','SERVICE'),
                    'request','tracking','NEW',JSON_OBJECT('shop',5000),JSON_ARRAY(),NOW(),NOW(),NOW()+INTERVAL 1 DAY)
                """).update();

            db.sql("""
                INSERT INTO attachments(id,shop_id,purpose,metadata,delete_after)
                VALUES ('draft','shop','FORM',JSON_OBJECT('sizeBytes',1234),NOW()+INTERVAL 1 HOUR)
                """).update();
            Flyway.configure().dataSource(source).load().migrate();
            assertThat(db.sql("SELECT reserved_bytes FROM shop_controls ORDER BY shop_id")
                    .query(Long.class).list()).containsExactly(0L,1234L);
            assertThat(db.sql("SHOW COLUMNS FROM vacancy_sources").query((r,n) -> r.getString(1)).list())
                    .containsExactlyInAnyOrder("source", "stop_reason", "stopped_at");
            assertThat(db.sql("SELECT source FROM vacancy_sources WHERE stop_reason IS NULL").query(String.class).list())
                    .containsExactlyInAnyOrderElementsOf(Arrays.stream(Source.values()).map(Enum::name).toList());
            assertThat(db.sql("SELECT definition->>'$.name' FROM shop_forms WHERE published AND follow_dates")
                    .query(String.class).single()).isEqualTo("Reviewed post");
            assertThat(db.sql("""
                    SELECT definition->>'$.kind' FROM shop_forms WHERE shop_id='shop' AND form_id='mp-mmvy'
                    AND NOT published AND definition->>'$.name'='Medhavi shop copy'
                    """).query(String.class).single()).isEqualTo("SCHOLARSHIP");
            assertThat(db.sql("""
                    SELECT definition->>'$.kind' FROM shop_forms WHERE shop_id='other' AND form_id='mp-mmvy'
                    AND published AND NOT follow_dates AND definition->>'$.closesAt'='2027-01-01T13:30:00Z'
                    AND definition->>'$.documents[0].label'='Class 12 certificate'
                    """).query(String.class).single()).isEqualTo("SCHOLARSHIP");
            assertThat(db.sql("SELECT definition->>'$.kind' FROM shop_forms WHERE form_id='mp-income'")
                    .query(String.class).single()).isEqualTo("SERVICE");
            assertThat(db.sql("""
                    SELECT definition->>'$.name' FROM form_applications
                    WHERE fees->>'$.shop'='5000' AND definition->>'$.kind'='SERVICE'
                    """)
                    .query(String.class).single()).isEqualTo("Original post");
        }
    }
}
