FROM eclipse-temurin:25-jdk AS build
WORKDIR /build
# The wrapper pins the ZIP checksum. Without unzip it would download the tarball instead.
RUN apt-get update && apt-get install -y --no-install-recommends unzip
COPY .mvn .mvn
COPY --chmod=755 mvnw .
COPY pom.xml .
COPY src/main src/main
RUN --mount=type=cache,target=/root/.m2 ./mvnw -B -ntp -DskipTests package

FROM eclipse-temurin:25-jre
WORKDIR /app
COPY --from=build /build/target/printdrop.jar /app/printdrop.jar
USER 10001:10001
ENV SPRING_PROFILES_ACTIVE=prod
EXPOSE 8081
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=70", "-Djava.awt.headless=true", "-jar", "/app/printdrop.jar"]
