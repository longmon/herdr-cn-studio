// tools/bake/roster.mjs — 24 Chinese R&D team member presets (indices 0..23).
export const SKIN_TONES = {
  cool_fair:  { base: "#FCE3D2", hi: "#FFF0E6", shade: "#E8C6B3", blush: "#F1998A", mouth: "#8F4A40" },
  warm_fair:  { base: "#F7D7BC", hi: "#FDE8D4", shade: "#E2BFA1", blush: "#EE927E", mouth: "#8A4538" },
  ivory_gold: { base: "#EFC8A4", hi: "#F8DAC0", shade: "#D7AF8B", blush: "#E88B72", mouth: "#834033" },
  wheat:      { base: "#DFB288", hi: "#EBC6A2", shade: "#C5966E", blush: "#DF8068", mouth: "#78382C" },
};

export const HAIR_COLORS = {
  jet_black:     { base: "#26232B", hi: "#423E4A", shade: "#1C1921", shine: 0.42 },
  tea_black:     { base: "#3A302C", hi: "#584B45", shade: "#2B221E", shine: 0.45 },
  chestnut:      { base: "#5B3F33", hi: "#7A594A", shade: "#452E24", shine: 0.48 },
  cool_charcoal: { base: "#3E414C", hi: "#5C6070", shade: "#2F323C", shine: 0.46 },
};

export const PANT_COLORS = {
  navy:     "#2E3B5C",
  charcoal: "#3D434D",
  slate:    "#5A627E",
  khaki:    "#8A6B52",
};

export const PANT_SHOE = {
  "#2E3B5C": "#232A3E",
  "#3D434D": "#262A31",
  "#5A627E": "#32374A",
  "#8A6B52": "#4B3A2E",
};

export const LANYARD_COLORS = {
  blue:   "#2E6BFF",
  orange: "#E07A3F",
  teal:   "#2BA5A8",
  red:    "#D95550",
  yellow: "#E0A82E",
  pink:   "#D97A96",
  green:  "#4E9F6E",
  gray:   "#5B6275",
};

export const ROSTER = [
  { id: 0,  name: "林晓", gender: "f", skin: "cool_fair",  hair: "long_straight", hairColor: "jet_black",     glasses: "none",         brow: "soft",     topStyle: "cardigan", top: "#E8B878", pants: "#2E3B5C", lanyard: "#2E6BFF", cup: "milktea",  faceBg: "#F4E4C8" },
  { id: 1,  name: "陈默", gender: "m", skin: "warm_fair",  hair: "short_fluffy",  hairColor: "jet_black",     glasses: "black-square", brow: "straight", topStyle: "hoodie",   top: "#4E6E8A", pants: "#3D434D", lanyard: "#E07A3F", cup: "thermos",  faceBg: "#D7E4EE" },
  { id: 2,  name: "苏晴", gender: "f", skin: "cool_fair",  hair: "bob_bangs",     hairColor: "chestnut",      glasses: "gold-round",   brow: "soft",     topStyle: "tee",      top: "#E8A59E", pants: "#5A627E", lanyard: "#2BA5A8", cup: "greentea", faceBg: "#F5DFDC" },
  { id: 3,  name: "周扬", gender: "m", skin: "ivory_gold", hair: "side_part",     hairColor: "tea_black",     glasses: "half-rim",     brow: "straight", topStyle: "polo",     top: "#5E8B7E", pants: "#8A6B52", lanyard: "#D95550", cup: "mug",      faceBg: "#D8E8E2" },
  { id: 4,  name: "唐糖", gender: "f", skin: "warm_fair",  hair: "half_bun",      hairColor: "chestnut",      glasses: "none",         brow: "soft",     topStyle: "plaid",    top: "#7E8EC2", pants: "#2E3B5C", lanyard: "#E0A82E", cup: "milktea",  faceBg: "#DFE4F4" },
  { id: 5,  name: "吴越", gender: "m", skin: "wheat",      hair: "buzz",          hairColor: "jet_black",     glasses: "none",         brow: "straight", topStyle: "jacket",   top: "#485460", pants: "#3D434D", lanyard: "#D97A96", cup: "thermos",  faceBg: "#DDE2E6" },
  { id: 6,  name: "许诺", gender: "f", skin: "ivory_gold", hair: "low_ponytail",  hairColor: "tea_black",     glasses: "black-square", brow: "soft",     topStyle: "hoodie",   top: "#96A888", pants: "#5A627E", lanyard: "#4E9F6E", cup: "greentea", faceBg: "#E2EBDB" },
  { id: 7,  name: "陆离", gender: "m", skin: "cool_fair",  hair: "short_fluffy",  hairColor: "cool_charcoal", glasses: "none",         brow: "straight", topStyle: "plaid",    top: "#C76E5A", pants: "#8A6B52", lanyard: "#5B6275", cup: "mug",      faceBg: "#F2DCD6" },
  { id: 8,  name: "沈知", gender: "f", skin: "warm_fair",  hair: "clip_bob",      hairColor: "jet_black",     glasses: "gold-round",   brow: "soft",     topStyle: "cardigan", top: "#A993B8", pants: "#2E3B5C", lanyard: "#2E6BFF", cup: "milktea",  faceBg: "#EAE2F0" },
  { id: 9,  name: "赵磊", gender: "m", skin: "wheat",      hair: "buzz",          hairColor: "cool_charcoal", glasses: "black-square", brow: "straight", topStyle: "tee",      top: "#6C8EAD", pants: "#3D434D", lanyard: "#E07A3F", cup: "thermos",  faceBg: "#DCE6F0" },
  { id: 10, name: "姜楠", gender: "f", skin: "cool_fair",  hair: "long_straight", hairColor: "tea_black",     glasses: "none",         brow: "straight", topStyle: "jacket",   top: "#D88A6C", pants: "#5A627E", lanyard: "#2BA5A8", cup: "greentea", faceBg: "#F4E0D8" },
  { id: 11, name: "顾言", gender: "m", skin: "ivory_gold", hair: "side_part",     hairColor: "jet_black",     glasses: "half-rim",     brow: "straight", topStyle: "cardigan", top: "#5C7873", pants: "#8A6B52", lanyard: "#D95550", cup: "mug",      faceBg: "#DCE6E4" },
  { id: 12, name: "温然", gender: "f", skin: "warm_fair",  hair: "bob_bangs",     hairColor: "jet_black",     glasses: "none",         brow: "soft",     topStyle: "hoodie",   top: "#E5C467", pants: "#2E3B5C", lanyard: "#E0A82E", cup: "milktea",  faceBg: "#F5EBD0" },
  { id: 13, name: "梁川", gender: "m", skin: "wheat",      hair: "short_fluffy",  hairColor: "chestnut",      glasses: "gold-round",   brow: "straight", topStyle: "jacket",   top: "#3E5C76", pants: "#3D434D", lanyard: "#D97A96", cup: "thermos",  faceBg: "#D8E2EB" },
  { id: 14, name: "夏萤", gender: "f", skin: "ivory_gold", hair: "half_bun",      hairColor: "tea_black",     glasses: "none",         brow: "soft",     topStyle: "polo",     top: "#D98C9B", pants: "#5A627E", lanyard: "#4E9F6E", cup: "greentea", faceBg: "#F4DFE3" },
  { id: 15, name: "何山", gender: "m", skin: "warm_fair",  hair: "side_part",     hairColor: "cool_charcoal", glasses: "black-square", brow: "straight", topStyle: "plaid",    top: "#6B8E6E", pants: "#8A6B52", lanyard: "#5B6275", cup: "mug",      faceBg: "#DEE9DF" },
  { id: 16, name: "白露", gender: "f", skin: "cool_fair",  hair: "low_ponytail",  hairColor: "chestnut",      glasses: "none",         brow: "straight", topStyle: "tee",      top: "#74A8A4", pants: "#2E3B5C", lanyard: "#2E6BFF", cup: "milktea",  faceBg: "#DCECEB" },
  { id: 17, name: "宋涛", gender: "m", skin: "wheat",      hair: "buzz",          hairColor: "jet_black",     glasses: "none",         brow: "straight", topStyle: "polo",     top: "#B86B4B", pants: "#3D434D", lanyard: "#E07A3F", cup: "thermos",  faceBg: "#EFE0D9" },
  { id: 18, name: "孟瑶", gender: "f", skin: "ivory_gold", hair: "clip_bob",      hairColor: "chestnut",      glasses: "half-rim",     brow: "soft",     topStyle: "hoodie",   top: "#8B7FA8", pants: "#5A627E", lanyard: "#2BA5A8", cup: "greentea", faceBg: "#E5E1EE" },
  { id: 19, name: "程曦", gender: "f", skin: "warm_fair",  hair: "long_straight", hairColor: "jet_black",     glasses: "black-square", brow: "soft",     topStyle: "polo",     top: "#E3A15F", pants: "#8A6B52", lanyard: "#D95550", cup: "mug",      faceBg: "#F5E5D4" },
  { id: 20, name: "冯笛", gender: "f", skin: "wheat",      hair: "bob_bangs",     hairColor: "tea_black",     glasses: "none",         brow: "soft",     topStyle: "cardigan", top: "#C97B84", pants: "#2E3B5C", lanyard: "#E0A82E", cup: "milktea",  faceBg: "#F2DEE0" },
  { id: 21, name: "魏薇", gender: "f", skin: "cool_fair",  hair: "half_bun",      hairColor: "cool_charcoal", glasses: "gold-round",   brow: "straight", topStyle: "jacket",   top: "#62849E", pants: "#3D434D", lanyard: "#D97A96", cup: "greentea", faceBg: "#DCE5EC" },
  { id: 22, name: "尤佳", gender: "f", skin: "ivory_gold", hair: "low_ponytail",  hairColor: "chestnut",      glasses: "none",         brow: "soft",     topStyle: "plaid",    top: "#C99D5B", pants: "#5A627E", lanyard: "#4E9F6E", cup: "thermos",  faceBg: "#F2E7D5" },
  { id: 23, name: "董岚", gender: "f", skin: "wheat",      hair: "clip_bob",      hairColor: "tea_black",     glasses: "none",         brow: "soft",     topStyle: "tee",      top: "#7D9B76", pants: "#8A6B52", lanyard: "#5B6275", cup: "mug",      faceBg: "#E1EADF" },
];
