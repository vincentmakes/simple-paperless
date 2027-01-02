extension String {
    /// For comparing names whatever their case, as Python's `casefold`. `lowercased()` is not enough: it
    /// keeps `ß` apart from `SS` and has two forms of the sigma.
    ///
    /// Foundation's `folding(options:locale:)` would do other things on Linux than on Apple's systems.
    func caseFolded() -> String {
        var result = ""
        for scalar in unicodeScalars {
            switch scalar.value {
            // The dotless i is a letter of its own, although its capital is an `I`.
            case 0x131: result.unicodeScalars.append(scalar)
            // A capital already, and so left alone by the rule below.
            case 0x1E9E: result += "ss"
            // Cherokee alone is folded to its capitals.
            case 0x13A0...0x13FD, 0xAB70...0xABBF: result += scalar.properties.uppercaseMapping
            default:
                for capital in scalar.properties.uppercaseMapping.unicodeScalars {
                    result += capital.properties.lowercaseMapping
                }
            }
        }
        return result
    }

    /// The order of Python, by code points. `<` compares a normalised form instead.
    func precedesByCodePoints(_ other: String) -> Bool {
        unicodeScalars.lexicographicallyPrecedes(other.unicodeScalars)
    }
}
