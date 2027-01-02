import Shell
import SwiftUI

/// The page, and around it the little that is the app's own.
struct RootView: View {
    @Bindable var model: AppModel
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        ZStack {
            Color("PageBackground").ignoresSafeArea()
            if !model.isStoreReadable {
                LockedView { model.openAgainIfNeeded() }
            } else if model.server == nil {
                ServerScreen(model: model, isFirst: true)
            } else {
                page
            }
        }
        .sheet(isPresented: $model.isChoosingServer) { ServerScreen(model: model, isFirst: false) }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { model.openAgainIfNeeded() }
        }
    }

    /// The bar has a place of its own below the page, so it never lies on the sign-in form.
    private var page: some View {
        VStack(spacing: 0) {
            WebView(controller: model.web)
                .opacity(model.hasPage ? 1 : 0)
                #if os(iOS)
                    // The page reaches below the notch and the home indicator and leaves room itself. Where the
                    // bar is, that ends above it.
                    .ignoresSafeArea(.container, edges: model.hasSession ? .all : [.top, .horizontal])
                #endif
            if !model.hasSession, let server = model.server {
                ServerBar(server: server) { model.isChoosingServer = true }
            }
        }
        // The web view makes room for the keyboard itself.
        .ignoresSafeArea(.keyboard)
        .overlay {
            if model.downloads.isRunning {
                ProgressView()
                    .controlSize(.large)
                    .padding(24)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
                    .accessibilityLabel(Texts.downloading)
            }
        }
    }
}

/// The keychain cannot be read yet.
private struct LockedView: View {
    let retry: @MainActor () -> Void

    var body: some View {
        VStack(spacing: 16) {
            Text(Texts.lockedTitle).font(.headline)
            Text(Texts.lockedText).foregroundStyle(.secondary).multilineTextAlignment(.center)
            Button(Texts.retry, action: retry).buttonStyle(.borderedProminent)
        }
        .padding(24)
    }
}
