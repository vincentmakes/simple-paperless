import Shell
import SwiftUI

/// Below the sign-in page: which server it signs in to, and the way to another one.
struct ServerBar: View {
    let server: ServerAddress
    let change: @MainActor () -> Void

    var body: some View {
        HStack(spacing: 8) {
            Text(Texts.serverBar(server.label))
                .foregroundStyle(.secondary)
                .lineLimit(1)
                .truncationMode(.middle)
            Button(action: change) {
                // The size of a finger, although it is only a word.
                Text(Texts.change).frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(.tint)
            .accessibilityLabel(Texts.changeServer)
            .accessibilityIdentifier("change-server")
        }
        .font(.footnote)
        .padding(.horizontal, 16)
        .frame(maxWidth: .infinity)
        .background(Color("PageBackground").ignoresSafeArea())
    }
}
