package me.chetqn.printdrop.repository;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.entity.OrderFile.Stored;
import me.chetqn.printdrop.entity.Shop;
import me.chetqn.printdrop.exception.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class FileRepository {
    private final JdbcClient db;

    public FileRepository(JdbcClient db) { this.db = db; }

    public List<Stored> insert(String jobId, List<OrderFile> files) {
        var batch = db.sql("""
                INSERT INTO job_files (job_id, file_id, position_in_job, storage_key, original_name,
                                       content_type, size_bytes, page_count, copies, page_range,
                                       paper_size, color_mode, sides)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """).batch();
        var stored = new ArrayList<Stored>(files.size());
        for (OrderFile file : files) {
            String key = "documents/" + UUID.randomUUID();
            batch.entry(List.of(jobId, file.id(), stored.size(), key, file.name(), file.contentType(),
                    file.sizeBytes(), file.pageCount(), file.copies(), file.pageRange(), file.paperSize().name(),
                    file.colorMode().name(), file.sides().name()));
            stored.add(new Stored(key, file));
        }
        batch.update();
        return stored;
    }

    public List<Stored> list(String jobId) {
        return db.sql("SELECT * FROM job_files WHERE job_id = ? ORDER BY position_in_job").param(jobId)
                .query((rs, row) -> new Stored(rs.getString("storage_key"), new OrderFile(
                        rs.getString("file_id"), rs.getString("original_name"), rs.getLong("size_bytes"),
                        rs.getString("content_type"), rs.getInt("page_count"), rs.getInt("copies"),
                        rs.getString("page_range"), Shop.Paper.valueOf(rs.getString("paper_size")),
                        OrderFile.Color.valueOf(rs.getString("color_mode")),
                        OrderFile.Sides.valueOf(rs.getString("sides"))))).list();
    }

    public String key(String jobId, String fileId) {
        return db.sql("SELECT storage_key FROM job_files WHERE job_id = ? AND file_id = ?")
                .params(jobId, fileId).query(String.class).optional().orElseThrow(ApiException::missing);
    }
}
