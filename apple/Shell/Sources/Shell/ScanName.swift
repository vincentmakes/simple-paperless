import Foundation

public enum ScanName {
    /// `Scan 2026-03-09 14.05.pdf`. In a fixed format, whatever the calendar and the digits of the user are: it
    /// becomes the title of the document, and should sort by date.
    public static func make(at date: Date, in timeZone: TimeZone = .current) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.timeZone = timeZone
        formatter.dateFormat = "yyyy-MM-dd HH.mm"
        return "Scan \(formatter.string(from: date)).pdf"
    }
}
