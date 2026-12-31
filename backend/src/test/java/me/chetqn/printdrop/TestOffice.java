package me.chetqn.printdrop;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Properties;
import java.util.UUID;

import org.springframework.test.context.DynamicPropertyRegistry;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;

final class TestOffice implements AutoCloseable {
    private final String password = UUID.randomUUID().toString();
    private final GenericContainer<?> office = new GenericContainer<>("gotenberg/gotenberg:9.16.0-libreoffice")
            .withEnv("GOTENBERG_API_BASIC_AUTH_USERNAME", "printdrop")
            .withEnv("GOTENBERG_API_BASIC_AUTH_PASSWORD", password)
            .withTmpFs(Map.of("/tmp", "rw,nosuid,nodev,noexec,size=384m,mode=1777",
                    "/home/gotenberg", "rw,nosuid,nodev,noexec,size=64m,uid=1001,gid=1001,mode=700"))
            .withCreateContainerCmdModifier(cmd -> cmd.getHostConfig().withReadonlyRootfs(true)
                    .withMemory(1024L * 1024 * 1024))
            .withExposedPorts(3000).waitingFor(Wait.forHttp("/health"));

    void configure(DynamicPropertyRegistry props) {
        var settings = new Properties();
        try (var file = Files.newBufferedReader(Path.of("../office.properties"))) {
            settings.load(file);
        } catch (IOException ex) {
            throw new IllegalStateException(ex);
        }
        settings.forEach((key, value) -> office.withEnv(key.toString(), value.toString()));
        office.start();
        props.add("printdrop.office.port", () -> office.getMappedPort(3000));
        props.add("printdrop.office.password", () -> password);
    }

    String temporaryDocuments() throws Exception {
        var check = office.execInContainer("find", "/tmp", "/home/gotenberg", "-type", "f",
                "(", "-iname", "*.docx", "-o", "-iname", "*.xlsx", "-o", "-iname", "*.pptx",
                "-o", "-iname", "*.pdf", ")");
        if (check.getExitCode() != 0) throw new IOException("Could not check converter workspace");
        return check.getStdout();
    }

    @Override public void close() { office.close(); }
}
