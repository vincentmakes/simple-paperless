import Foundation

/// What the gateway was made with, for the routes.
struct GatewayContext: Sendable {
    let configuration: Configuration
    let sessions: any SessionStore
    let upstream: Upstream
}

/// One request, as a route sees it: everything from outside goes through a rule.
///
/// Read the parameters of the path first, then those of the query, then the body. That is the order in which
/// the Python gateway reports what is wrong.
struct Call: Sendable {
    /// The body of a route that wants JSON.
    enum JSONBody: Sendable {
        case empty
        /// It was not declared as JSON, whatever it is.
        case anotherType
        case value(JSONValue)
    }

    let context: GatewayContext
    let request: GatewayRequest
    let query: Query
    private let parameters: [String: String]
    private let json: JSONBody

    init(
        context: GatewayContext, request: GatewayRequest, parameters: [String: String],
        json: JSONBody
    ) {
        self.context = context
        self.request = request
        self.query = Query(request.query)
        self.parameters = parameters
        self.json = json
    }

    /// A parameter of the path, `{document_id}` in the route.
    func path<Value>(_ name: String, _ rule: Rule<Value>) throws -> Value {
        do {
            return try rule.read(.string(parameters[name] ?? ""))
        } catch let failure as ValidationFailure {
            throw failure.inside(name).apiError
        }
    }

    /// The body, for a route that is declared with `body: .json`.
    func body<Value>(_ rule: Rule<Value>) throws -> Value {
        let value: JSONValue
        switch json {
        case .empty: throw ValidationFailure("Field required").apiError
        // No model takes `null`, so this is refused as what it is: no object.
        case .anotherType: value = .null
        case .value(let sent): value = sent
        }
        do {
            return try rule.read(value)
        } catch let failure as ValidationFailure {
            throw failure.apiError
        }
    }

    /// The body as a model.
    func body<Model: RequestModel>(as: Model.Type = Model.self) throws -> Model {
        try body(Rule<Model>.model)
    }
}

extension Call.JSONBody {
    /// Reads the body, without a look at what it says.
    init(of request: GatewayRequest) throws {
        let data = try request.body.read()
        if data.isEmpty {
            self = .empty
        } else if Self.isJSON(request.headers["Content-Type"]) {
            do {
                self = .value(try JSONValue(parsing: data))
            } catch JSONError.syntax(let position) {
                throw ValidationFailure("JSON decode error", at: [String(position)]).apiError
            } catch is JSONError {
                throw ApiError.invalidRequest("There was an error parsing the body")
            }
        } else {
            self = .anotherType
        }
    }

    private static func isJSON(_ contentType: String?) -> Bool {
        let type = (contentType ?? "").prefix { $0 != ";" }.lowercased().trimmingWhitespace()
        return type == "application/json" || type.hasPrefix("application/") && type.hasSuffix("+json")
    }
}
