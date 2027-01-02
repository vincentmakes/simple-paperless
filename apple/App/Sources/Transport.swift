import Foundation
import Gateway
import Shell

// The app talks to the network in one way only, that of the gateway: the same rules for redirects, cookies and
// certificates hold for the check of an address and for what follows.

func makeTransport() -> any UpstreamTransport {
    URLSessionTransport()
}

extension ServerProbe {
    init(through transport: any UpstreamTransport) {
        self.init { url, headers, timeout in
            try await transport.send(
                UpstreamRequest(method: "GET", url: url, headers: headers, body: .none, timeout: timeout))
        }
    }
}
