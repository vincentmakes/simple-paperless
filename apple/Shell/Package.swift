// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "Shell",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "Shell", targets: ["Shell"])],
    dependencies: [.package(path: "../Gateway")],
    targets: [
        .target(name: "Shell", dependencies: [.product(name: "Gateway", package: "Gateway")]),
        .testTarget(name: "ShellTests", dependencies: ["Shell"]),
    ],
    swiftLanguageModes: [.v6]
)
