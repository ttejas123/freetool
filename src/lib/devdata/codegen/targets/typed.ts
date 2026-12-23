/* Java, Kotlin, C#, C++, Go, Rust, Swift, Dart and Objective-C. */
import { fieldName, ident, kw, uniqueNames, type Field, type Model, type Naming, type ObjDef, type TypeRef } from '../model';
import type { GenOptions } from '../types';

const naming = (o: GenOptions, dflt: Naming): Naming => (o.naming === 'auto' ? dflt : o.naming);
const names = (ob: ObjDef, o: GenOptions, dflt: Naming, reserved: Set<string>, esc?: (s: string) => string) => uniqueNames(ob.fields.map((f) => ident(fieldName(f.json, naming(o, dflt)), reserved, esc)));
const lit = (s: string) => JSON.stringify(s);
/** Kotlin and Dart read $ in strings as interpolation. */
const litNoInterp = (s: string) => JSON.stringify(s).replace(/\$/g, '\\$');
const rootItem = (m: Model): string | null => (m.root.k === 'object' ? m.root.name : m.root.k === 'array' && m.root.of.k === 'object' ? m.root.of.name : null);
const rootNote = (m: Model, c = '//') => (m.root.k === 'object' ? '' : `${c} The document is ${m.root.k === 'array' ? 'a list' : 'a single value'}; ${rootItem(m) ? `read it as a list of ${rootItem(m)}.` : 'there are no object types to generate.'}\n`);

/* ---------------- Java ---------------- */
const JAVA_KW = kw('abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null var record yield');
export const java = (m: Model, o: GenOptions): string => {
  const jt = (t: TypeRef, boxed = false): string => {
    switch (t.k) {
      case 'prim':
        if (t.p === 'string') return 'String';
        if (t.p === 'integer') return t.big ? 'java.math.BigInteger' : boxed ? 'Long' : 'long';
        if (t.p === 'number') return t.big ? 'java.math.BigDecimal' : boxed ? 'Double' : 'double';
        if (t.p === 'boolean') return boxed ? 'Boolean' : 'boolean';
        return 'Object';
      case 'object':
        return t.name;
      case 'array':
        return `List<${jt(t.of, true)}>`;
      case 'union':
        return 'Object';
    }
  };
  const record = o.javaStyle === 'record';
  const classes = m.objects.map((ob) => {
    const ns = names(ob, o, 'camel', JAVA_KW);
    const types = ob.fields.map((f) => jt(f.type, f.optional || f.nullable));
    if (record) {
      const comps = ob.fields.map((f, i) => `${f.json !== ns[i] ? `@JsonProperty(${lit(f.json)}) ` : ''}${types[i]} ${ns[i]}`).join(',\n        ');
      return `    @JsonIgnoreProperties(ignoreUnknown = true)\n    public record ${ob.name}(\n        ${comps}\n    ) {}`;
    }
    const fields = ob.fields.map((f, i) => `        @JsonProperty(${lit(f.json)})\n        private ${types[i]} ${ns[i]};`).join('\n\n');
    const acc = ob.fields
      .map((_, i) => {
        const cap = ns[i].charAt(0).toUpperCase() + ns[i].slice(1);
        const get = types[i] === 'boolean' ? 'is' : 'get';
        return `        public ${types[i]} ${get}${cap}() { return ${ns[i]}; }\n        public void set${cap}(${types[i]} ${ns[i]}) { this.${ns[i]} = ${ns[i]}; }`;
      })
      .join('\n\n');
    return `    @JsonIgnoreProperties(ignoreUnknown = true)\n    public static class ${ob.name} {\n${fields}\n\n${acc}\n    }`;
  });
  const outer = `${o.rootName}Models`;
  const pkg = o.pkg ? `package ${o.pkg};\n\n` : '';
  return `${pkg}// Jackson (com.fasterxml.jackson.core:jackson-databind)\nimport com.fasterxml.jackson.annotation.JsonIgnoreProperties;\nimport com.fasterxml.jackson.annotation.JsonProperty;\nimport java.util.List;\n\n${rootNote(m)}public final class ${outer} {\n    private ${outer}() {}\n\n${classes.join('\n\n')}\n}\n`;
};

/* ---------------- Kotlin ---------------- */
const KT_KW = kw('as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while');
export const kotlin = (m: Model, o: GenOptions): string => {
  const kt = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        return t.p === 'string' ? 'String' : t.p === 'integer' ? (t.big ? 'String /* larger than Long: read as text */' : 'Long') : t.p === 'number' ? 'Double' : t.p === 'boolean' ? 'Boolean' : 'JsonElement';
      case 'object':
        return t.name;
      case 'array':
        return `List<${kt(t.of)}>`;
      case 'union':
        return 'JsonElement';
    }
  };
  const classes = m.objects.map((ob) => {
    const ns = names(ob, o, 'camel', KT_KW, (s) => `\`${s}\``);
    const props = ob.fields.map((f, i) => `    ${f.json !== ns[i] ? `@SerialName(${litNoInterp(f.json)}) ` : ''}val ${ns[i]}: ${kt(f.type)}${f.optional || f.nullable ? '? = null' : ''}`).join(',\n');
    return `@Serializable\ndata class ${ob.name}(\n${props}\n)`;
  });
  const usesEl = classes.some((c) => c.includes('JsonElement'));
  return `${o.pkg ? `package ${o.pkg}\n\n` : ''}import kotlinx.serialization.SerialName\nimport kotlinx.serialization.Serializable\n${usesEl ? 'import kotlinx.serialization.json.JsonElement\n' : ''}\n${rootNote(m)}${classes.join('\n\n')}\n`;
};

/* ---------------- C# ---------------- */
const CS_KW = kw('abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while');
export const csharp = (m: Model, o: GenOptions): string => {
  const ct = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        return t.p === 'string' ? 'string' : t.p === 'integer' ? (t.big ? 'System.Numerics.BigInteger' : 'long') : t.p === 'number' ? (t.big ? 'decimal' : 'double') : t.p === 'boolean' ? 'bool' : 'JsonElement';
      case 'object':
        return t.name;
      case 'array':
        return `List<${ct(t.of)}>`;
      case 'union':
        return 'JsonElement';
    }
  };
  const classes = m.objects.map((ob) => {
    const ns = names(ob, o, 'pascal', CS_KW, (s) => `@${s}`).map((n) => (n === ob.name ? `${n}Value` : n));
    const props = ob.fields
      .map((f, i) => {
        const t = ct(f.type);
        const nullable = f.optional || f.nullable;
        const init = !nullable && (t === 'string' || t.startsWith('List<') || t === ob.name || /^[A-Z]/.test(t)) && t !== 'JsonElement' ? (t === 'string' ? ' = "";' : ' = new();') : '';
        return `    [JsonPropertyName(${lit(f.json)})]\n    public ${t}${nullable ? '?' : ''} ${ns[i]} { get; set; }${init}`;
      })
      .join('\n\n');
    return `public class ${ob.name}\n{\n${props}\n}`;
  });
  const ns = o.pkg || 'Models';
  return `// System.Text.Json\nusing System.Collections.Generic;\nusing System.Text.Json;\nusing System.Text.Json.Serialization;\n\n#nullable enable\n\nnamespace ${ns};\n\n${rootNote(m)}${classes.join('\n\n')}\n`;
};

/* ---------------- C++ (nlohmann::json) ---------------- */
const CPP_KW = kw('alignas alignof and asm auto bool break case catch char class const constexpr continue decltype default delete do double else enum explicit export extern false float for friend goto if inline int long mutable namespace new noexcept not nullptr operator or private protected public register return short signed sizeof static struct switch template this throw true try typedef typeid typename union unsigned using virtual void volatile while');
export const cpp = (m: Model, o: GenOptions): string => {
  const ct = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        return t.p === 'string' ? 'std::string' : t.p === 'integer' ? (t.big ? 'std::string /* larger than int64: kept as text */' : 'int64_t') : t.p === 'number' ? 'double' : t.p === 'boolean' ? 'bool' : 'nlohmann::json';
      case 'object':
        return t.name;
      case 'array':
        return `std::vector<${ct(t.of)}>`;
      case 'union':
        return 'nlohmann::json';
    }
  };
  const structs = m.objects.map((ob) => {
    const ns = names(ob, o, 'snake', CPP_KW);
    const fields = ob.fields.map((f, i) => `    ${f.optional || f.nullable ? `std::optional<${ct(f.type)}>` : ct(f.type)} ${ns[i]};`).join('\n');
    const from = ob.fields
      .map((f, i) =>
        f.optional || f.nullable
          ? `    if (j.contains(${lit(f.json)}) && !j.at(${lit(f.json)}).is_null()) x.${ns[i]} = j.at(${lit(f.json)}).get<${ct(f.type).replace(/ \/\*.*\*\//, '')}>();`
          : `    j.at(${lit(f.json)}).get_to(x.${ns[i]});`,
      )
      .join('\n');
    const to = ob.fields.map((f, i) => (f.optional || f.nullable ? `    if (x.${ns[i]}) j[${lit(f.json)}] = *x.${ns[i]};` : `    j[${lit(f.json)}] = x.${ns[i]};`)).join('\n');
    return `struct ${ob.name} {\n${fields}\n};\n\ninline void from_json(const nlohmann::json& j, ${ob.name}& x) {\n${from}\n}\n\ninline void to_json(nlohmann::json& j, const ${ob.name}& x) {\n    j = nlohmann::json::object();\n${to}\n}`;
  });
  return `// Uses nlohmann/json (https://github.com/nlohmann/json)\n#pragma once\n#include <cstdint>\n#include <optional>\n#include <string>\n#include <vector>\n#include <nlohmann/json.hpp>\n\n${rootNote(m)}namespace ${o.pkg || 'models'} {\n\n${structs.join('\n\n')}\n\n} // namespace\n`;
};

/* ---------------- Go ---------------- */
const GO_KW = kw('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var');
export const go = (m: Model, o: GenOptions): string => {
  let usesBig = false;
  const gt = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        if (t.p === 'integer' && t.big) {
          usesBig = true;
          return 'json.Number';
        }
        return t.p === 'string' ? 'string' : t.p === 'integer' ? 'int64' : t.p === 'number' ? 'float64' : t.p === 'boolean' ? 'bool' : 'any';
      case 'object':
        return t.name;
      case 'array':
        return `[]${gt(t.of)}`;
      case 'union':
        return 'any';
    }
  };
  const structs = m.objects.map((ob) => {
    const ns = names(ob, o, 'pascal', GO_KW).map((n) => n.charAt(0).toUpperCase() + n.slice(1)).map((n) => (/^_/.test(n) ? `X${n}` : n));
    const types = ob.fields.map((f) => {
      const t = gt(f.type);
      return (f.optional || f.nullable) && t !== 'any' && !t.startsWith('[]') ? `*${t}` : t;
    });
    const w1 = Math.max(...ns.map((n) => n.length), 0);
    const w2 = Math.max(...types.map((n) => n.length), 0);
    const fields = ob.fields.map((f, i) => `\t${ns[i].padEnd(w1)} ${types[i].padEnd(w2)} \`json:"${f.json.replace(/"/g, '\\"')}${f.optional ? ',omitempty' : ''}"\``).join('\n');
    return `type ${ob.name} struct {\n${fields}\n}`;
  });
  const root = m.root.k !== 'object' ? `\ntype ${m.rootName} ${gt(m.root)}\n` : '';
  return `package ${o.pkg || 'models'}\n${usesBig ? '\nimport "encoding/json"\n\n// json.Number keeps integers larger than int64 exactly; decode with Decoder.UseNumber().\n' : ''}\n${structs.join('\n\n')}\n${root}`;
};

/* ---------------- Rust (serde) ---------------- */
const RS_KW = kw('as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while abstract become box do final macro override priv typeof unsized virtual yield try');
export const rust = (m: Model, o: GenOptions): string => {
  const rt = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        return t.p === 'string' ? 'String' : t.p === 'integer' ? (t.big ? 'serde_json::Number' : 'i64') : t.p === 'number' ? 'f64' : t.p === 'boolean' ? 'bool' : 'serde_json::Value';
      case 'object':
        return t.name;
      case 'array':
        return `Vec<${rt(t.of)}>`;
      case 'union':
        return 'serde_json::Value';
    }
  };
  const structs = m.objects.map((ob) => {
    const ns = names(ob, o, 'snake', RS_KW, (s) => `r#${s}`).map((n) => (n === 'self' || n === 'Self' || n === 'super' || n === 'crate' ? `${n}_` : n));
    const fields = ob.fields
      .map((f, i) => {
        const attrs: string[] = [];
        if (f.json !== ns[i].replace(/^r#/, '')) attrs.push(`rename = ${lit(f.json)}`);
        if (f.optional) attrs.push('skip_serializing_if = "Option::is_none"', 'default');
        return `${attrs.length ? `    #[serde(${attrs.join(', ')})]\n` : ''}    pub ${ns[i]}: ${f.optional || f.nullable ? `Option<${rt(f.type)}>` : rt(f.type)},`;
      })
      .join('\n');
    return `#[derive(Debug, Clone, Serialize, Deserialize)]\npub struct ${ob.name} {\n${fields}\n}`;
  });
  const root = m.root.k !== 'object' ? `\npub type ${m.rootName} = ${rt(m.root)};\n` : '';
  return `// serde = { version = "1", features = ["derive"] }, serde_json = { version = "1", features = ["arbitrary_precision"] }\nuse serde::{Deserialize, Serialize};\n\n${structs.join('\n\n')}\n${root}`;
};

/* ---------------- Swift (Codable) ---------------- */
const SW_KW = kw('associatedtype class deinit enum extension fileprivate func import init inout internal let open operator private protocol public rethrows static struct subscript typealias var break case continue default defer do else fallthrough for guard if in repeat return switch where while as Any catch false is nil super self Self throw throws true try');
export const swift = (m: Model, o: GenOptions): string => {
  const st = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        return t.p === 'string' ? 'String' : t.p === 'integer' ? (t.big ? 'Decimal' : 'Int') : t.p === 'number' ? (t.big ? 'Decimal' : 'Double') : t.p === 'boolean' ? 'Bool' : 'JSONValue';
      case 'object':
        return t.name;
      case 'array':
        return `[${st(t.of)}]`;
      case 'union':
        return 'JSONValue';
    }
  };
  let usesAny = false;
  const structs = m.objects.map((ob) => {
    const ns = names(ob, o, 'camel', SW_KW, (s) => `\`${s}\``);
    const props = ob.fields
      .map((f, i) => {
        const t = st(f.type);
        if (t.includes('JSONValue')) usesAny = true;
        return `    let ${ns[i]}: ${t}${f.optional || f.nullable ? '?' : ''}`;
      })
      .join('\n');
    const needKeys = ob.fields.some((f, i) => f.json !== ns[i].replace(/`/g, ''));
    const keys = needKeys ? `\n\n    enum CodingKeys: String, CodingKey {\n${ob.fields.map((f, i) => `        case ${ns[i]}${f.json !== ns[i].replace(/`/g, '') ? ` = ${lit(f.json)}` : ''}`).join('\n')}\n    }` : '';
    return `struct ${ob.name}: Codable {\n${props}${keys}\n}`;
  });
  const any = usesAny
    ? `\n\n/// Any JSON value (for fields whose type varies).\nenum JSONValue: Codable {\n    case string(String), number(Double), bool(Bool), object([String: JSONValue]), array([JSONValue]), null\n\n    init(from decoder: Decoder) throws {\n        let c = try decoder.singleValueContainer()\n        if c.decodeNil() { self = .null }\n        else if let v = try? c.decode(Bool.self) { self = .bool(v) }\n        else if let v = try? c.decode(Double.self) { self = .number(v) }\n        else if let v = try? c.decode(String.self) { self = .string(v) }\n        else if let v = try? c.decode([JSONValue].self) { self = .array(v) }\n        else { self = .object(try c.decode([String: JSONValue].self)) }\n    }\n\n    func encode(to encoder: Encoder) throws {\n        var c = encoder.singleValueContainer()\n        switch self {\n        case .string(let v): try c.encode(v)\n        case .number(let v): try c.encode(v)\n        case .bool(let v): try c.encode(v)\n        case .object(let v): try c.encode(v)\n        case .array(let v): try c.encode(v)\n        case .null: try c.encodeNil()\n        }\n    }\n}`
    : '';
  const root = m.root.k !== 'object' ? `\n\ntypealias ${m.rootName} = ${st(m.root)}` : '';
  return `import Foundation\n\n${structs.join('\n\n')}${root}${any}\n`;
};

/* ---------------- Dart ---------------- */
const DART_KW = kw('abstract as assert async await break case catch class const continue covariant default deferred do dynamic else enum export extends extension external factory false final finally for Function get hide if implements import in interface is late library mixin new null on operator part required rethrow return set show static super switch sync this throw true try typedef var void while with yield');
export const dart = (m: Model, o: GenOptions): string => {
  const dt = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        return t.p === 'string' ? 'String' : t.p === 'integer' ? (t.big ? 'BigInt' : 'int') : t.p === 'number' ? 'double' : t.p === 'boolean' ? 'bool' : 'dynamic';
      case 'object':
        return t.name;
      case 'array':
        return `List<${dt(t.of)}>`;
      case 'union':
        return 'dynamic';
    }
  };
  const read = (t: TypeRef, e: string): string => {
    switch (t.k) {
      case 'prim':
        if (t.p === 'number') return `(${e} as num).toDouble()`;
        if (t.p === 'integer' && t.big) return `BigInt.parse(${e}.toString())`;
        return t.p === 'any' ? e : `${e} as ${dt(t)}`;
      case 'object':
        return `${t.name}.fromJson(${e} as Map<String, dynamic>)`;
      case 'array':
        return `(${e} as List<dynamic>).map((e) => ${read(t.of, 'e')}).toList()`;
      case 'union':
        return e;
    }
  };
  const write = (t: TypeRef, e: string, nullable: boolean): string => {
    const q = nullable ? '?' : '';
    switch (t.k) {
      case 'object':
        return `${e}${q}.toJson()`;
      case 'array':
        return t.of.k === 'object' ? `${e}${q}.map((e) => e.toJson()).toList()` : e;
      case 'prim':
        return t.p === 'integer' && t.big ? `${e}${q}.toString()` : e;
      default:
        return e;
    }
  };
  const classes = m.objects.map((ob) => {
    const ns = names(ob, o, 'camel', DART_KW, (s) => `${s}Value`);
    const nul = ob.fields.map((f) => f.optional || f.nullable || dt(f.type) === 'dynamic');
    const fields = ob.fields.map((f, i) => `  final ${dt(f.type)}${nul[i] && dt(f.type) !== 'dynamic' ? '?' : ''} ${ns[i]};`).join('\n');
    const ctor = `  const ${ob.name}({\n${ob.fields.map((_, i) => `    ${nul[i] ? '' : 'required '}this.${ns[i]},`).join('\n')}\n  });`;
    const from = `  factory ${ob.name}.fromJson(Map<String, dynamic> json) => ${ob.name}(\n${ob.fields
      .map((f, i) => `        ${ns[i]}: ${nul[i] && dt(f.type) !== 'dynamic' ? `json[${litNoInterp(f.json)}] == null ? null : ` : ''}${read(f.type, `json[${litNoInterp(f.json)}]`)},`)
      .join('\n')}\n      );`;
    const to = `  Map<String, dynamic> toJson() => {\n${ob.fields.map((f, i) => `        ${litNoInterp(f.json)}: ${write(f.type, ns[i], nul[i])},`).join('\n')}\n      };`;
    return `class ${ob.name} {\n${fields}\n\n${ctor}\n\n${from}\n\n${to}\n}`;
  });
  return `${rootNote(m)}${classes.join('\n\n')}\n`;
};

/* ---------------- Objective-C ---------------- */
const OBJC_KW = kw('auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while id self super nil YES NO BOOL Class SEL IMP description hash init copy new alloc');
export const objc = (m: Model, o: GenOptions): string => {
  const prefix = (o.pkg || '').replace(/[^A-Z]/g, '').slice(0, 3);
  const cls = (n: string) => `${prefix}${n}`;
  const ot = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        return t.p === 'string' ? 'NSString *' : t.p === 'any' ? 'id ' : 'NSNumber *';
      case 'object':
        return `${cls(t.name)} *`;
      case 'array':
        return `NSArray<${ot(t.of).trim().replace(/^id$/, 'id')}> *`;
      case 'union':
        return 'id ';
    }
  };
  const header = m.objects.map((ob) => {
    const ns = names(ob, o, 'camel', OBJC_KW, (s) => `${s}Value`);
    const props = ob.fields.map((f, i) => `@property (nonatomic, ${f.type.k === 'prim' && f.type.p === 'string' ? 'copy' : 'strong'}${f.optional || f.nullable ? ', nullable' : ''}) ${ot(f.type)}${ns[i]}; // "${f.json}"`).join('\n');
    return `@interface ${cls(ob.name)} : NSObject\n${props}\n+ (nullable instancetype)fromDictionary:(NSDictionary<NSString *, id> *)dict;\n@end`;
  });
  const impl = m.objects.map((ob) => {
    const ns = names(ob, o, 'camel', OBJC_KW, (s) => `${s}Value`);
    const lines = ob.fields
      .map((f, i) => {
        const k = `@${lit(f.json)}`;
        if (f.type.k === 'object') return `    id ${ns[i]}Raw = dict[${k}];\n    if ([${ns[i]}Raw isKindOfClass:[NSDictionary class]]) obj.${ns[i]} = [${cls(f.type.name)} fromDictionary:${ns[i]}Raw];`;
        if (f.type.k === 'array' && f.type.of.k === 'object') {
          const c = cls(f.type.of.name);
          return `    id ${ns[i]}Raw = dict[${k}];\n    if ([${ns[i]}Raw isKindOfClass:[NSArray class]]) {\n        NSMutableArray *items = [NSMutableArray array];\n        for (id item in ${ns[i]}Raw) { if ([item isKindOfClass:[NSDictionary class]]) { id v = [${c} fromDictionary:item]; if (v) [items addObject:v]; } }\n        obj.${ns[i]} = items;\n    }`;
        }
        const klass = f.type.k === 'prim' ? (f.type.p === 'string' ? 'NSString' : f.type.p === 'any' ? null : 'NSNumber') : f.type.k === 'array' ? 'NSArray' : null;
        return klass ? `    id ${ns[i]}Raw = dict[${k}];\n    if ([${ns[i]}Raw isKindOfClass:[${klass} class]]) obj.${ns[i]} = ${ns[i]}Raw;` : `    id ${ns[i]}Raw = dict[${k}];\n    if (${ns[i]}Raw != [NSNull null]) obj.${ns[i]} = ${ns[i]}Raw;`;
      })
      .join('\n');
    return `@implementation ${cls(ob.name)}\n+ (nullable instancetype)fromDictionary:(NSDictionary<NSString *, id> *)dict {\n    if (![dict isKindOfClass:[NSDictionary class]]) return nil;\n    ${cls(ob.name)} *obj = [[self alloc] init];\n${lines}\n    return obj;\n}\n@end`;
  });
  const fwd = m.objects.map((ob) => `@class ${cls(ob.name)};`).join('\n');
  return `// ${o.rootName}.h\n#import <Foundation/Foundation.h>\n\nNS_ASSUME_NONNULL_BEGIN\n\n${fwd}\n\n${header.join('\n\n')}\n\nNS_ASSUME_NONNULL_END\n\n// ${o.rootName}.m\n\n${impl.join('\n\n')}\n`;
};

export const _test = { names, rootItem };
export type { Field };
