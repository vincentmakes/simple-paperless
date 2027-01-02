public enum KeychainGroup {
    /// The keychain group that the Info.plist names: `ABCDE12345.me.verdet.simplepaperless`.
    ///
    /// The team in front comes from the signature. Without one the rest is left over, which is no group of anybody,
    /// and to ask the keychain for it would be an error. So that counts as none.
    public static func name(in value: String?) -> String? {
        guard let value, let dot = value.firstIndex(of: "."), value[dot...].count > 1 else { return nil }
        let team = value[..<dot]
        let isTeam =
            team.count == 10 && team.allSatisfy { $0.isASCII && ($0.isNumber || $0.isUppercase) }
        return isTeam ? value : nil
    }
}
