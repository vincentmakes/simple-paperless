import Accessibility
import Shell
import SwiftUI

/// Says something to whoever uses VoiceOver.
@MainActor
func announce(_ text: String) {
    AccessibilityNotification.Announcement(text).post()
}

/// The sheet: what is sent, how far it is, and one button.
struct ShareView: View {
    let model: ShareModel

    var body: some View {
        VStack(spacing: 0) {
            Text(Texts.title)
                .font(.headline)
                .padding(16)
                .accessibilityAddTraits(.isHeader)
            Divider()
            content.frame(maxWidth: .infinity, maxHeight: .infinity)
            Divider()
            HStack {
                Spacer()
                button
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        }
        #if os(macOS)
            .frame(width: 420, height: 320)
        #else
            .background(Color(uiColor: .systemBackground))
        #endif
    }

    @ViewBuilder private var content: some View {
        if model.needsSignIn {
            Message(text: Texts.signInFirst)
        } else if model.list.entries.isEmpty {
            Message(text: Texts.nothing)
        } else {
            List(model.list.entries) { FileRow(entry: $0) }
                .listStyle(.plain)
        }
    }

    @ViewBuilder private var button: some View {
        if model.isSending {
            Button(action: model.cancel) { label(Texts.cancel) }
                .keyboardShortcut(.cancelAction)
                .disabled(model.isCancelling)
        } else {
            Button(action: model.close) { label(Texts.done) }
                .keyboardShortcut(.defaultAction)
        }
    }

    @ViewBuilder private func label(_ text: String) -> some View {
        #if os(iOS)
            // The size of a finger.
            Text(text).frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        #else
            Text(text)
        #endif
    }
}

private struct Message: View {
    let text: String

    var body: some View {
        Text(text).multilineTextAlignment(.center).padding(24)
    }
}

private struct FileRow: View {
    let entry: ShareList.Entry

    var body: some View {
        HStack(spacing: 12) {
            // The sentence beside it says the same.
            symbol.frame(width: 24, height: 24).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.name).lineLimit(1).truncationMode(.middle)
                Text(Texts.sentence(for: entry.state)).font(.footnote).foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var symbol: some View {
        switch entry.state {
        case .waiting: Image(systemName: "clock").foregroundStyle(.secondary)
        case .sending: ProgressView().controlSize(.small)
        case .sent: Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
        case .failed: Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
        case .cancelled: Image(systemName: "minus.circle").foregroundStyle(.secondary)
        }
    }
}
