import Foundation
import Gateway
import Testing

@testable import Shell

/// The cases of `backend/tests/api/test_static.py`, and what is different in an app.
@Suite struct StaticFilesTests {
    private let folder = Folder()
    private let files: StaticFiles

    init() throws {
        folder.write("outside", to: "secret.txt")
        folder.write("<html>app</html>", to: "static/index.html")
        folder.write("// worker", to: "static/sw.js")
        folder.write("// worker", to: "static/registerSW.js")
        folder.write("{}", to: "static/manifest.webmanifest")
        folder.write("MIT", to: "static/licences.txt")
        folder.write("<svg/>", to: "static/favicon.svg")
        folder.write("png", to: "static/icons/icon-192.png")
        folder.write("// app", to: "static/assets/app-1a2b.js")
        folder.write("// worker", to: "static/assets/pdf.worker-3c.mjs")
        folder.write("outside", to: "static/.DS_Store")
        folder.write("map", to: "static/assets/pdfjs/1/cmaps/78 H.bcmap")
        for (link, target) in [
            ("static/assets/link", "secret.txt"), ("static/up", "."),
        ] {
            try FileManager.default.createSymbolicLink(
                at: folder.url.appendingPathComponent(link),
                withDestinationURL: folder.url.appendingPathComponent(target))
        }
        files = StaticFiles(root: folder.url.appendingPathComponent("static"))
    }

    @Test(arguments: ["/", "/index.html", "/documents/41", "/login", "/deep/link", "//", "/assetsx"])
    func thePageForEveryPath(path: String) async throws {
        let response = files.respond(method: "GET", path: path)
        #expect(response.status == 200)
        #expect(try await response.text() == "<html>app</html>")
        #expect(response.headers["Cache-Control"] == "no-cache")
        #expect(response.headers["Content-Type"] == "text/html; charset=utf-8")
        #expect(response.headers["Content-Length"] == "16")
    }

    @Test(arguments: [
        ("/assets/app-1a2b.js", "text/javascript", "public, max-age=31536000, immutable"),
        ("/assets/pdf.worker-3c.mjs", "text/javascript", "public, max-age=31536000, immutable"),
        (
            "/assets/pdfjs/1/cmaps/78%20H.bcmap", "application/octet-stream",
            "public, max-age=31536000, immutable"
        ),
        ("/icons/icon-192.png", "image/png", "public, max-age=3600"),
        ("/licences.txt", "text/plain", "public, max-age=3600"),
        ("/favicon.svg", "image/svg+xml", "public, max-age=3600"),
    ])
    func aFile(path: String, type: String, cache: String) {
        let response = files.respond(method: "GET", path: path)
        #expect(response.status == 200)
        #expect(response.headers["Content-Type"]?.hasPrefix(type) == true)
        #expect(response.headers["Cache-Control"] == cache)
    }

    @Test(arguments: ["/", "/favicon.svg", "/assets/missing.js"])
    func everyAnswerHasTheSecurityHeaders(path: String) {
        let headers = files.respond(method: "GET", path: path).headers
        for field in SecurityHeaders.all.fields { #expect(headers[field.name] == field.value) }
    }

    @Test(arguments: [
        "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/../secret.txt", "/assets/..%2f..%2fsecret.txt",
        "/assets/../../secret.txt", "/assets/link", "/up/secret.txt", "/%2fetc%2fpasswd", "//etc/passwd",
        "/x%00y", "/index.html%00.js", "/..%5csecret.txt", "/%252e%252e/secret.txt", "/.DS_Store",
        "/%ff%fe", "/" + String(repeating: "a", count: 5000),
    ])
    func nothingOutsideIsServed(path: String) async throws {
        let response = files.respond(method: "GET", path: path)
        let text = try await response.text()
        #expect(!text.contains("outside") && !text.contains("root:"))
        #expect(response.status == 404 || text == "<html>app</html>")
    }

    @Test(arguments: [
        "/assets/app-old.js", "/assets/", "/assets", "//assets/x.js", "/%61ssets/x.js", "/Assets/x.js",
    ])
    func aMissingAssetIsNeverThePage(path: String) async throws {
        // `/assets` alone is no asset, and no file either.
        let response = files.respond(method: "GET", path: path)
        #expect(response.status == (path == "/assets" ? 200 : 404))
        if path != "/assets" { #expect(try await response.text().contains("not_found")) }
    }

    /// The last ones matter on a Mac, whose file system finds them.
    @Test(arguments: [
        "/sw.js", "/registerSW.js", "/manifest.webmanifest", "/SW.js", "/%73w.js", "//sw.js",
    ])
    func whatInstallsAWebAppIsNotThere(path: String) {
        #expect(files.respond(method: "GET", path: path).status == 404)
    }

    @Test func headHasTheHeadersOnly() async throws {
        let response = files.respond(method: "HEAD", path: "/")
        #expect(response.status == 200)
        #expect(response.headers["Content-Length"] == "16")
        #expect(try await response.text() == "")
    }

    @Test(arguments: ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
    func nothingElseIsAllowed(method: String) {
        #expect(files.respond(method: method, path: "/").status == 405)
    }

    @Test func anEmptyBundleIsNoticed() {
        #expect(files.isComplete)
        let empty = StaticFiles(root: folder.url.appendingPathComponent("nowhere"))
        #expect(!empty.isComplete)
        #expect(empty.respond(method: "GET", path: "/").status == 404)
    }
}

/// The client as it is really built. `npm run build` in `frontend/` makes it.
@Suite struct BuiltClientTests {
    private static let dist = repository.appendingPathComponent("frontend/dist")
    /// CI sets the variable where it has built the client: a skipped test would go unnoticed there.
    private static let runs =
        ProcessInfo.processInfo.environment["REQUIRE_BUILT_CLIENT"] == "1"
        || StaticFiles(root: dist).isComplete

    @Test(.enabled(if: runs, "frontend/dist is missing: run npm run build"))
    func everyFileIsServedWithAKnownType() throws {
        let files = StaticFiles(root: Self.dist)
        let paths = try #require(
            FileManager.default.enumerator(atPath: Self.dist.path)?.allObjects as? [String])
        var scripts = 0
        for path in paths {
            let url = Self.dist.appendingPathComponent(path)
            guard try url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else { continue }
            let encoded = try #require(
                path.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed))
            let response = files.respond(method: "GET", path: "/\(encoded)")
            if ["sw.js", "registerSW.js", "manifest.webmanifest"].contains(path) {
                #expect(response.status == 404, "\(path)")
                continue
            }
            #expect(response.status == 200, "\(path)")
            let type = response.headers["Content-Type"] ?? ""
            switch url.pathExtension {
            case "js", "mjs":
                scripts += 1
                #expect(type.hasPrefix("text/javascript"), "\(path)")
            case "bcmap", "pfb", "":
                break
            default:
                // A new kind of file needs a line in `ContentTypes`, unless nobody asks for its type.
                let isLicence = url.lastPathComponent.hasPrefix("LICENSE")
                #expect(isLicence || type != "application/octet-stream", "\(path)")
            }
        }
        #expect(scripts > 10)
        #expect(paths.contains { $0.contains("pdf.worker") && $0.hasSuffix("js") })
    }

    /// An inline script would be refused by the policy, and nobody would see why.
    @Test(.enabled(if: runs, "frontend/dist is missing: run npm run build"))
    func thePageLoadsItsScriptsFromFiles() async throws {
        let html = try await StaticFiles(root: Self.dist).respond(method: "GET", path: "/").text()
        #expect(html.contains(#"<script type="module""#))
        #expect(!html.contains("<script>"))
    }
}

/// The root of the repository, from where this file is.
let repository = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent().deletingLastPathComponent()
