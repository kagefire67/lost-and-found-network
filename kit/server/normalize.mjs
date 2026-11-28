// Text normalisation for search fields and ownership answers, in English and Arabic.
//
// Why: an owner may type "Gym Card", "gym-card" or "بطاقة الجيم". Before comparing
// anything we turn text into one plain form, so the check is about meaning, not typing.
// Everything here is deterministic: no AI is involved, so it cannot be prompt-injected.

export class Normalize {
  /**
   * Words that mean the same category. The first word of each group is the canonical one.
   */
  static CATEGORY_SYNONYMS = [
    ["wallet", "purse", "billfold", "card holder", "cardholder", "محفظة", "محفظه", "جزدان"],
    ["phone", "mobile", "smartphone", "iphone", "cellphone", "cell phone", "هاتف", "جوال", "موبايل", "تلفون"],
    ["bag", "backpack", "handbag", "rucksack", "tote", "شنطة", "شنطه", "حقيبة", "حقيبه"],
    ["keys", "key", "keychain", "car key", "مفاتيح", "مفتاح"],
    ["laptop", "notebook computer", "macbook", "لابتوب", "حاسوب محمول"],
    ["passport", "جواز", "جواز سفر"],
    ["headphones", "earphones", "earbuds", "airpods", "سماعات", "سماعة"],
    ["glasses", "sunglasses", "spectacles", "نظارة", "نظاره", "نظارات"],
    ["watch", "smartwatch", "ساعة", "ساعه"],
    ["umbrella", "مظلة", "مظله", "شمسية"],
  ];

  /**
   * Words that mean the same colour.
   */
  static COLOUR_SYNONYMS = [
    ["black", "أسود", "اسود", "سوداء", "سودا"],
    ["white", "أبيض", "ابيض", "بيضاء"],
    ["brown", "tan", "بني", "بنية"],
    ["blue", "navy", "أزرق", "ازرق", "زرقاء", "كحلي"],
    ["red", "maroon", "أحمر", "احمر", "حمراء"],
    ["green", "أخضر", "اخضر", "خضراء"],
    ["grey", "gray", "silver", "رمادي", "فضي"],
    ["pink", "وردي", "زهري"],
    ["gold", "beige", "ذهبي", "بيج"],
  ];

  /**
   * Turn text into a plain comparable form: lower case, Arabic letter variants unified,
   * diacritics and punctuation removed, digits made ASCII, spaces collapsed.
   *
   * :param text: Any text, or a non-string (treated as empty).
   * :return: The normalised text.
   */
  static text(text) {
    if (typeof text !== "string") {
      return "";
    }
    return text
      .normalize("NFKC")
      .toLowerCase()
      // Arabic diacritics (harakat) and the tatweel stretching character.
      .replace(/[ً-ْٰـ]/g, "")
      // Alef variants -> plain alef; alef maqsura -> ya; ta marbuta -> ha.
      .replace(/[آأإ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      // Arabic-Indic and Persian digits -> ASCII digits.
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
      // Anything that is not a letter or digit becomes a space.
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
      .replace(/\s+/g, " ");
  }

  /**
   * Map a category word to its canonical form, such as "purse" -> "wallet".
   *
   * :param text: The category as typed.
   * :return: The canonical category, or the normalised text when it is not in a group.
   */
  static category(text) {
    return Normalize.canonical(text, Normalize.CATEGORY_SYNONYMS);
  }

  /**
   * Map a colour word to its canonical form, such as "اسود" -> "black".
   *
   * :param text: The colour as typed.
   * :return: The canonical colour, or the normalised text when it is not in a group.
   */
  static colour(text) {
    return Normalize.canonical(text, Normalize.COLOUR_SYNONYMS);
  }

  /**
   * Find the synonym group a phrase belongs to.
   *
   * :param text: The phrase as typed.
   * :param groups: Synonym groups; the first entry of each is canonical.
   * :return: The canonical word, or the normalised text.
   */
  static canonical(text, groups) {
    const plain = Normalize.text(text);
    for (const group of groups) {
      for (const word of group) {
        const w = Normalize.text(word);
        // Whole-phrase match, or the phrase contains the word ("black leather" -> black).
        if (plain === w || ` ${plain} `.includes(` ${w} `)) {
          return Normalize.text(group[0]);
        }
      }
    }
    return plain;
  }

  /**
   * A phrase's words, de-duplicated and sorted, so word order doesn't matter:
   * "zip broken" and "broken zip" both become "broken zip".
   *
   * :param text: Any text.
   * :return: The canonical word set as one string.
   */
  static wordSet(text) {
    return [...new Set(Normalize.text(text).split(" ").filter(Boolean))].sort().join(" ");
  }

  /**
   * Every set of 1 to 4 words from an answer (order-free), so an accepted phrase is found
   * inside a longer answer: "the zip is broken" contains the set "broken zip".
   * Only the first 14 distinct words count, which keeps this small (at most ~1,500 sets).
   *
   * :param text: An answer as typed.
   * :return: A Set of canonical word sets.
   */
  static phrases(text) {
    const words = [...new Set(Normalize.text(text).split(" ").filter(Boolean))].slice(0, 14).sort();
    const out = new Set();
    const pick = (start, chosen) => {
      if (chosen.length) out.add(chosen.join(" "));
      if (chosen.length === 4) return;
      for (let i = start; i < words.length; i += 1) pick(i + 1, [...chosen, words[i]]);
    };
    pick(0, []);
    return out;
  }
}
