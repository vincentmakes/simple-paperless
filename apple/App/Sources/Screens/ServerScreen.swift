import Shell
import SwiftUI

/// Asks for the address of the server: at the first start, and as a sheet later on.
struct ServerScreen: View {
    let model: AppModel
    let isFirst: Bool

    private struct Problem: Equatable {
        let text: String
        var offer: ServerAddress?
    }

    @Environment(\.dismiss) private var dismiss
    @State private var typed = ""
    @State private var isChecking = false
    @State private var problem: Problem?
    /// An address that is good, while the user is asked whether to sign out.
    @State private var confirmed: ServerAddress?
    @State private var isConfirming = false
    @FocusState private var isFocused: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(isFirst ? Texts.serverTitleFirst : Texts.changeServer)
                    .font(.title2.bold())
                    .accessibilityAddTraits(.isHeader)
                Text(Texts.serverIntro).foregroundStyle(.secondary)
                field
                if typed.lowercased().hasPrefix("http://") {
                    Label(Texts.serverHTTPNote, systemImage: "lock.open")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                if let problem { ProblemView(text: problem.text, offer: problem.offer, use: useOffer) }
                buttons
            }
            .frame(maxWidth: 440, alignment: .leading)
            .padding(24)
            .frame(maxWidth: .infinity)
        }
        #if os(macOS)
            .frame(minWidth: 440, minHeight: 320)
        #endif
        .interactiveDismissDisabled(isChecking)
        .onAppear {
            typed = model.server?.text ?? ""
            isFocused = true
        }
        .confirmationDialog(
            Texts.signOutTitle, isPresented: $isConfirming, titleVisibility: .visible, presenting: confirmed
        ) { address in
            Button(Texts.signOutAndChange, role: .destructive) { Task { await use(address) } }
            Button(Texts.cancel, role: .cancel) {}
        } message: { _ in
            Text(Texts.signOutText)
        }
    }

    private var field: some View {
        TextField(Texts.serverField, text: $typed, prompt: Text(verbatim: "https://paperless.example.com"))
            .textFieldStyle(.roundedBorder)
            .autocorrectionDisabled()
            #if os(iOS)
                .keyboardType(.URL)
                .textInputAutocapitalization(.never)
                .submitLabel(.continue)
            #endif
            .frame(minHeight: 44)
            .focused($isFocused)
            .disabled(isChecking)
            .onSubmit(check)
            .onChange(of: typed) { problem = nil }
            .accessibilityIdentifier("server-address")
    }

    private var buttons: some View {
        HStack(spacing: 12) {
            Button(action: check) {
                HStack(spacing: 8) {
                    if isChecking { ProgressView().controlSize(.small) }
                    Text(isChecking ? Texts.checking : Texts.proceed)
                }
                .frame(minHeight: 32)
            }
            .buttonStyle(.borderedProminent)
            .disabled(isChecking)
            .accessibilityIdentifier("server-continue")
            if !isFirst {
                Button(Texts.cancel) { dismiss() }
                    .frame(minHeight: 44)
                    .disabled(isChecking)
            }
        }
    }

    private func useOffer(_ address: ServerAddress) {
        typed = address.text
        // After the change of the field, which clears the message.
        Task { check() }
    }

    private func check() {
        guard !isChecking else { return }
        problem = nil
        let address: ServerAddress
        do {
            address = try ServerAddress(typed: typed)
        } catch {
            problem = Problem(text: Texts.sentence(for: error))
            return
        }
        guard address != model.server else { return dismiss() }
        isChecking = true
        Task {
            let answer = await model.probe.ask(address)
            isChecking = false
            switch answer {
            case .ok where model.hasSession:
                confirmed = address
                isConfirming = true
            case .ok:
                await use(address)
            case .redirects(let offer):
                problem = Problem(
                    text: offer == nil ? Texts.redirectsElsewhere : Texts.redirects, offer: offer)
            case .notPaperless:
                problem = Problem(text: Texts.notPaperless)
            case .unreachable:
                problem = Problem(text: address.isLocal ? Texts.unreachableLocal : Texts.unreachable)
            case .timeout:
                problem = Problem(text: Texts.timeout)
            }
        }
    }

    private func use(_ address: ServerAddress) async {
        do {
            try await model.use(address)
            dismiss()
        } catch {
            SystemLog.report(error, while: "Storing the server")
            problem = Problem(text: Texts.notStored)
        }
    }
}

private struct ProblemView: View {
    let text: String
    let offer: ServerAddress?
    let use: @MainActor (ServerAddress) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(text, systemImage: "exclamationmark.triangle")
                .accessibilityIdentifier("server-problem")
            if let offer {
                Button(Texts.useInstead(offer.text)) { use(offer) }
                    .frame(minHeight: 44)
            }
        }
    }
}
