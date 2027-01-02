// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "Gateway",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "Gateway", targets: ["Gateway"])],
    targets: [
        .target(name: "Gateway"),
        .testTarget(name: "GatewayTests", dependencies: ["Gateway"]),
    ],
    swiftLanguageModes: [.v6]
)
