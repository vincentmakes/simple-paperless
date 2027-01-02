import XCTest

/// One way through the whole app, by hand so to speak: sign in and see the list. Everything that can be tested
/// without the screen is in the other tests.
final class SignInUITests: XCTestCase {
    @MainActor
    func testSigningInShowsTheDocuments() throws {
        continueAfterFailure = false
        let server = ProcessInfo.processInfo.environment["FAKE_PAPERLESS_URL"] ?? "http://127.0.0.1:8010"
        let app = XCUIApplication()
        app.launchEnvironment["SIMPLE_PAPERLESS_TEST_SERVER"] = server
        app.launch()

        let page = app.webViews.firstMatch
        let username = page.textFields["Username"]
        XCTAssertTrue(username.waitForExistence(timeout: 60))
        // The app's own bar is there as long as nobody is signed in.
        let bar = app.buttons["change-server"]
        XCTAssertTrue(bar.waitForExistence(timeout: 10))

        username.tap()
        username.typeText("demo")
        let password = page.secureTextFields["Password"]
        password.tap()
        // With the return key, which sends the form: the button may be below the keyboard.
        password.typeText("demo\n")

        // "24 documents", the line above the list.
        let count = page.staticTexts.matching(
            NSPredicate(format: "label MATCHES %@", "^[1-9][0-9,]* documents?$"))
        XCTAssertTrue(count.firstMatch.waitForExistence(timeout: 60))
        XCTAssertTrue(bar.waitForNonExistence(timeout: 10))
    }
}
