import Foundation

/// The name of a shared file. It becomes the title of the document, and its ending should fit the content.
public enum SharedName {
    /// - Parameters:
    ///   - suggested: What the other app calls it, often without an ending.
    ///   - original: The name of the file that was handed over. The system makes one up if it knows none.
    ///   - type: The type in which it was handed over.
    ///   - usualEnding: The ending that the system knows for the type.
    public static func make(
        suggested: String?, original: String?, type: String, usualEnding: String? = nil,
        at date: Date = Date(), in timeZone: TimeZone = .current
    ) -> String {
        let originalParts = parts(of: original ?? "")
        let ending = originalParts.ending ?? SharedType.endings[type]?.first ?? usualEnding
        let isMadeUp = UUID(uuidString: originalParts.stem) != nil
        guard let name = text(suggested) ?? (isMadeUp ? nil : text(original)) else {
            let kind = SharedType.isPicture(type) ? "Picture" : "Document"
            let stem = "\(kind) \(ScanName.stamp(date, in: timeZone))"
            return ending.map { "\(stem).\($0)" } ?? stem
        }
        guard let ending else { return name }

        let (stem, current) = parts(of: name)
        guard let current = current?.lowercased() else { return "\(name).\(ending)" }
        let fitting = SharedType.endings[type] ?? []
        if current == ending.lowercased() || fitting.contains(current) { return name }
        if SharedType.endings.values.joined().contains(current) {
            // `IMG_0001.HEIC`, which was handed over as a JPEG. Of a type that says nothing, the name knows more.
            return fitting.isEmpty ? name : "\(stem).\(ending)"
        }
        return "\(name).\(ending)"
    }

    private static func text(_ name: String?) -> String? {
        let name = name?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return name.isEmpty ? nil : name
    }

    /// `Invoice 2026.03` has no ending, only a dot.
    private static func parts(of name: String) -> (stem: String, ending: String?) {
        guard let dot = name.lastIndex(of: "."), dot != name.startIndex else { return (name, nil) }
        let ending = name[name.index(after: dot)...]
        let isEnding =
            (1...10).contains(ending.count)
            && ending.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) }
            && ending.contains(where: \.isLetter)
        return isEnding ? (String(name[..<dot]), String(ending)) : (name, nil)
    }
}
