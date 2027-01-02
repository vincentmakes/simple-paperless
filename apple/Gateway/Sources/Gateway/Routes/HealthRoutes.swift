enum HealthRoutes {
    static let all: [Route] = [
        // Whether the gateway itself runs. Paperless-ngx is not asked.
        .open(.get, "/health") { call in
            .json(["status": "ok", "version": .string(call.context.configuration.appVersion)])
        }
    ]
}
