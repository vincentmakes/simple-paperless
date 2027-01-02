import Foundation
import Testing

@testable import Gateway

/// The cases of `backend/tests/services/test_upstream_errors.py`.
@Suite struct UpstreamErrorTests {
    private func error(_ body: JSONValue) -> ApiError {
        UpstreamErrors.error(status: 400, body: body.encoded())
    }

    @Test func validationErrorsOfAnyShape() {
        let cases: [(JSONValue, [String: [String]])] = [
            (["title": ["Too long.", "Bad."]], ["title": ["Too long.", "Bad."]]),
            (["title": "Too long."], ["title": ["Too long."]]),
            (["tags": ["0": ["Not a number."]]], ["tags": ["Not a number."]]),
            (["document": ["Unsupported type."]], ["file": ["Unsupported type."]]),
            (["filter_rules": [[:], ["value": ["Too long."]]]], ["filters": ["Too long."]]),
            (["sort_field": ["Too long."]], ["ordering": ["Too long."]]),
            (["parent": ["Too deep."]], ["parent": ["Too deep."]]),
            (["non_field_errors": ["Nope."]], [:]),
            (["Nope."], [:]), ("Nope.", [:]), ([:], [:]), (.null, [:]),
        ]
        for (body, fields) in cases {
            let error = error(body)
            #expect(error.status == 400 && error.code == "validation_error" && error.fields == fields)
            #expect(!error.message.isEmpty)
        }
        #expect(error([:]).message == "Paperless-ngx refused the input.")
    }

    @Test func aTakenNameAlwaysLooksTheSame() {
        let bodies: [JSONValue] = [
            ["name": ["tag with this name already exists: must be unique."]],
            ["error": "Object violates owner / name unique constraint"],
            ["error": ["Object violates owner / name unique constraint"]],
            ["non_field_errors": ["The fields owner, name must make a unique set."]],
        ]
        for body in bodies {
            #expect(error(body).fields == ["name": ["This name is already in use."]])
            #expect(error(body).message == "This name is already in use.")
        }
    }

    @Test func theMessageIsTheFirstGeneralOneOrElseTheFirstOfAll() {
        #expect(error(["z": "1", "a": "2"]).message == "1")
        #expect(error(["z": "1", "detail": "2", "error": "3"]).message == "2")
        #expect(error(["a": .string(String(repeating: "x", count: 400))]).message.count == 300)
    }

    @Test(arguments: [
        (400, "400 validation_error"), (401, "401 not_authenticated"), (403, "403 permission_denied"),
        (404, "404 not_found"), (406, "502 paperless_error"), (413, "413 file_too_large"),
        (418, "502 paperless_error"), (429, "429 rate_limited"), (302, "502 paperless_error"),
        (500, "502 paperless_error"), (503, "502 paperless_error"),
    ])
    func noErrorBodyNeedsToBeJSON(status: Int, expected: String) {
        let error = UpstreamErrors.error(status: status, body: Data("<h1>Secret internals</h1>".utf8))
        #expect("\(error.status) \(error.code)" == expected)
        #expect(!error.message.contains("Secret internals"))
    }
}
