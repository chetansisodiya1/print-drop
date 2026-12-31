package me.chetqn.printdrop.repository;

import java.time.Duration;
import java.time.Instant;
import java.util.*;
import me.chetqn.printdrop.entity.Vacancy.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import static me.chetqn.printdrop.repository.SqlTime.utc;

/** One immutable snapshot per publisher in this process. Only access stops survive a restart. */
@Repository
public class VacancyRepository {
    private final JdbcClient db;
    private final EnumMap<Source, Row> rows = new EnumMap<>(Source.class);
    private final Map<Source, Stop> stopped = new EnumMap<>(Source.class);
    private final Map<Source, Instant> unsaved = new EnumMap<>(Source.class);

    public VacancyRepository(JdbcClient db) {
        this.db = db;
        for (var source : Source.values()) {
            var initial = new State(source, 0, null, null, 0, null, null);
            rows.put(source, new Row(initial, Snapshot.EMPTY, null));
        }
    }

    public record State(Source source, long revision, Instant checkedAt, Instant nextCheck, int failures,
                        String etag, String lastModified) {}
    public record Lease(State state, Instant expires) {}
    public record Row(State state, Snapshot snapshot, Lease lease) {}

    public synchronized List<Row> rows() { return List.copyOf(rows.values()); }
    public synchronized List<State> states() { return rows.values().stream().map(Row::state).toList(); }
    public synchronized Snapshot read(State state) { return rows.get(state.source()).snapshot(); }
    public synchronized Stop stopped(Source source) { return stopped.get(source); }

    // Called before the scheduled refresh, never during typing, listing or submission.
    public void loadStops() {
        // If a database write failed, stay closed locally and persist it as soon as the database recovers.
        Map<Source, Instant> pending;
        synchronized (this) { pending = Map.copyOf(unsaved); }
        for (var stop : pending.entrySet()) persist(stop.getKey(), stop.getValue());
        var stops = db.sql("SELECT source, stop_reason FROM vacancy_sources WHERE stop_reason IS NOT NULL")
                .query((r, n) -> Map.entry(Source.valueOf(r.getString(1)), Stop.valueOf(r.getString(2)))).list();
        for (var entry : stops) latch(entry.getKey(), entry.getValue());
    }

    public void stop(Source source, Stop reason, Instant now) {
        synchronized (this) {
            latch(source, reason);
            unsaved.putIfAbsent(source, now);
        }
        persist(source, now);
    }

    private void persist(Source source, Instant now) {
        db.sql("UPDATE vacancy_sources SET stop_reason=?, stopped_at=? WHERE source=? AND stop_reason IS NULL")
                .params(stopped(source).name(), utc(now), source.name()).update();
        synchronized (this) { unsaved.remove(source); }
    }

    private synchronized void latch(Source source, Stop reason) {
        if (stopped.putIfAbsent(source, reason) != null) return;
        var s = rows.get(source).state();
        rows.put(source, new Row(new State(source, s.revision() + 1, s.checkedAt(), null, 0, null, null),
                Snapshot.EMPTY, null));
    }

    public synchronized Optional<Lease> claim(State state, Instant now) {
        var row = rows.get(state.source());
        if (stopped.containsKey(state.source()) || !row.state().equals(state)
                || (state.nextCheck() != null && now.isBefore(state.nextCheck()))
                || (row.lease() != null && now.isBefore(row.lease().expires()))) return Optional.empty();
        var lease = new Lease(state, now.plus(Duration.ofMinutes(3)));
        rows.put(state.source(), new Row(state, row.snapshot(), lease));
        return Optional.of(lease);
    }

    public synchronized void complete(Lease lease, Instant now, Instant next, String etag, String modified, Snapshot changed) {
        var state = lease.state();
        var row = rows.get(state.source());
        if (lease != row.lease()) return;
        var updated = new State(state.source(), state.revision() + (changed == null ? 0 : 1),
                now, next, 0, etag, modified);
        rows.put(state.source(), new Row(updated, changed == null ? row.snapshot() : changed, null));
    }

    public synchronized void retry(Lease lease, Instant next) {
        var s = lease.state();
        var row = rows.get(s.source());
        if (lease != row.lease()) return;
        var updated = new State(s.source(), s.revision(), s.checkedAt(), next, s.failures() + 1, s.etag(), s.lastModified());
        rows.put(s.source(), new Row(updated, row.snapshot(), null));
    }
}
