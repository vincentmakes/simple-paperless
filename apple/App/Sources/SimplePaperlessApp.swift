import SwiftUI

@main
struct SimplePaperlessApp: App {
    @State private var model = AppModel(Launch.dependencies())

    var body: some Scene {
        #if os(macOS)
            // One window, because there is one web view. Closing it ends the app.
            Window(Text(Texts.appName), id: "main") {
                RootView(model: model)
                    .frame(minWidth: 400, minHeight: 500)
            }
            .defaultSize(width: 1280, height: 820)
            .commands {
                CommandGroup(after: .appSettings) {
                    Button(Texts.menuChangeServer) { model.isChoosingServer = true }
                        .disabled(model.server == nil)
                }
            }
        #else
            WindowGroup {
                RootView(model: model)
            }
        #endif
    }
}
