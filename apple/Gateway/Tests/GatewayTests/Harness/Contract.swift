import Foundation

@testable import Gateway

/// What is replayed of the recorded cases, and what is not and why.
enum Contract {
    /// Modules of `backend/tests/api/` whose routes are not ported yet, or single tests of a ported
    /// module that need such a route (`module::test`, without parameters). Their cases are skipped.
    ///
    /// This list must be empty when stage 2 ends. Whoever ports a route takes its entries out; an entry that
    /// fits no case fails `theListsFitTheCases`.
    static let pendingModules = [
        // GET /tasks/{task_id}; the one about rotating wants GET /documents/{document_id}/preview as well.
        "test_documents.py::test_a_queued_bulk_edit_is_done_when_its_task_is",
        "test_documents.py::test_rotate_is_done_when_the_document_has_a_new_version",
        // GET /documents/{document_id}/thumb and /preview.
        "test_documents.py::test_paperless_answers_with_an_error",
        "test_documents.py::test_paperless_does_not_answer",
        "test_documents.py::test_unknown_document",
        // POST /documents/upload.
        "test_documents.py::test_a_reader_cannot_write",
        "test_files.py",
        "test_uploads.py",
        // POST /documents/upload and GET /tasks/{id}.
        "test_nested_tags.py::test_an_uploaded_document_gets_the_parents_too",
        // Needs no route. The list and the settings are asked for side by side, and the recording lacks the
        // second request: its server answers without a pause, so Python cancels that request before it begins.
        // Over a network it sends both, as here; `aRefusedListIsAnError` in SavedViewTests.swift has the rest.
        "test_saved_views.py::test_the_list_may_be_refused",
    ]

    /// Flags of cases that do not say everything, or that depend on a browser's cookies.
    static let flagsNotReplayed: Set = [
        "concurrent", "manual_cookies", "partial", "unattributed_upstream",
    ]

    /// Settings of the Python gateway that mean nothing in the app, each with the reason. One that is neither
    /// here nor in `configuration(for:paperlessURL:)` fails the case, so that somebody decides.
    static let ignoredSettings = [
        "environment": "decides about cookies and API docs of a deployment; the app has neither",
        "login_rate_limit": "the app has one user, who has no reason to guess their own password",
        "session_cookie_secure": "the app has no cookie",
    ]

    struct UnknownSetting: Error, CustomStringConvertible {
        let name: String
        var description: String {
            "unknown setting \(name): map it in Contract.configuration, or ignore it with a reason"
        }
    }

    static func configuration(
        for settings: JSONObject, paperlessURL: String
    ) throws -> Configuration {
        for (name, _) in settings where !mappedSettings.contains(name) && ignoredSettings[name] == nil {
            throw UnknownSetting(name: name)
        }
        let timeout = settings["paperless_timeout_seconds"]
        return try Configuration(
            paperlessURL: settings["paperless_url"]?.string ?? paperlessURL,
            publicURL: settings["paperless_public_url"]?.string,
            maxUploadMB: settings["max_upload_mb"]?.int ?? 100,
            maxDocuments: settings["max_documents"]?.int ?? 10_000,
            rescanTag: settings["rescan_tag"]?.string ?? "",
            timeoutSeconds: try timeout.map(Rule<Double>.number.read) ?? 30,
            appVersion: version())
    }

    private static let mappedSettings: Set = [
        "paperless_url", "paperless_public_url", "max_upload_mb", "max_documents", "rescan_tag",
        "paperless_timeout_seconds",
    ]

    // ── The cases ────────────────────────────────────────────────────────────

    static let howToGetThem = "Run `make contract` at the root of the repository first."

    /// The cases, or the sentence that says why there are none.
    static let loaded: Result<[Case], Unavailable> = load(from: directory)

    struct Unavailable: Error { let reason: String }

    static var directory: URL {
        if let path = ProcessInfo.processInfo.environment["CONTRACT_DIR"], !path.isEmpty {
            return URL(fileURLWithPath: path, isDirectory: true)
        }
        return repository.appendingPathComponent("apple/contract/cases", isDirectory: true)
    }

    static func load(from directory: URL) -> Result<[Case], Unavailable> {
        let files =
            (try? FileManager.default.contentsOfDirectory(
                at: directory, includingPropertiesForKeys: nil)) ?? []
        let cases = files.filter { $0.pathExtension == "json" }
        guard !cases.isEmpty else {
            return .failure(
                Unavailable(reason: "There is no case in \(directory.path). \(howToGetThem)"))
        }
        do {
            return .success(
                try cases.sorted { $0.lastPathComponent < $1.lastPathComponent }.map { file in
                    do {
                        return try Case(JSONValue(parsing: Data(contentsOf: file)))
                    } catch {
                        throw Unavailable(reason: "\(file.lastPathComponent): \(error)")
                    }
                })
        } catch {
            return .failure(error as? Unavailable ?? Unavailable(reason: "\(error)"))
        }
    }

    static var all: [Case] { (try? loaded.get()) ?? [] }

    static var replayed: [Case] {
        all.filter { pendingEntry(for: $0) == nil && $0.flags.allSatisfy { !flagsNotReplayed.contains($0) } }
    }

    static func pendingEntry(for one: Case) -> String? {
        let test = String(one.name.prefix { $0 != "[" })
        return pendingModules.first { $0 == one.module || $0 == test }
    }

    static var summary: String {
        var lines = ["Contract: \(all.count) cases, \(replayed.count) replayed"]
        for flag in flagsNotReplayed.sorted() {
            lines.append("  not replayed, flag \(flag): \(all.filter { $0.flags.contains(flag) }.count)")
        }
        for entry in pendingModules {
            lines.append("  pending, \(entry): \(all.filter { pendingEntry(for: $0) == entry }.count)")
        }
        return lines.joined(separator: "\n")
    }

    // ── The repository ───────────────────────────────────────────────────────

    private static let repository: URL = {
        var url = URL(fileURLWithPath: #filePath)
        // apple/Gateway/Tests/GatewayTests/Harness/Contract.swift
        for _ in 0..<6 { url.deleteLastPathComponent() }
        return url
    }()

    /// The one that the recorded answers name.
    private static func version() throws -> String {
        try String(contentsOf: repository.appendingPathComponent("VERSION"), encoding: .utf8)
            .trimmingWhitespace()
    }
}

extension Rule where Value == Double {
    fileprivate static var number: Rule<Double> {
        Rule { json in
            switch json {
            case .int(let value): return Double(value)
            case .double(let value): return value
            default: throw ValidationFailure("Input should be a valid number")
            }
        }
    }
}
