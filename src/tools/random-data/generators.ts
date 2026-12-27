import type { Faker } from '@faker-js/faker';

/*
 * Field types and value makers for the random data generator.
 * Every maker takes the Faker instance, so the chosen country (locale) and seed apply.
 */

export type FieldCategory = 'Basics' | 'People' | 'Contact' | 'Places' | 'Money' | 'Shop' | 'Dates' | 'Internet' | 'Text' | 'Fun';

export type FieldType =
  | 'rowNumber' | 'uuid' | 'boolean' | 'integer' | 'float' | 'oneOf' | 'color'
  | 'firstName' | 'lastName' | 'fullName' | 'gender' | 'jobTitle' | 'jobArea' | 'bio' | 'prefix' | 'company' | 'age'
  | 'email' | 'phone' | 'userName' | 'url' | 'avatar'
  | 'street' | 'streetAddress' | 'city' | 'state' | 'country' | 'countryCode' | 'zipCode' | 'latitude' | 'longitude' | 'timeZone'
  | 'amount' | 'price' | 'currencyCode' | 'currencyName' | 'creditCardNumber' | 'creditCardCVV' | 'iban' | 'bic' | 'accountName'
  | 'productName' | 'productDescription' | 'productCategory' | 'productMaterial' | 'isbn' | 'sku' | 'department'
  | 'pastDate' | 'futureDate' | 'recentDate' | 'birthdate' | 'time'
  | 'ipv4' | 'ipv6' | 'mac' | 'userAgent' | 'password' | 'fileName' | 'mimeType' | 'domain'
  | 'word' | 'words' | 'sentence' | 'paragraph' | 'slug'
  | 'dish' | 'ingredient' | 'songName' | 'musicGenre' | 'artist' | 'animal' | 'vehicle';

export type FieldTypeInfo = { id: FieldType; label: string; category: FieldCategory };

export const FIELD_TYPES: FieldTypeInfo[] = [
  { id: 'rowNumber', label: 'Row number (1, 2, 3…)', category: 'Basics' },
  { id: 'uuid', label: 'ID (UUID)', category: 'Basics' },
  { id: 'integer', label: 'Whole number', category: 'Basics' },
  { id: 'float', label: 'Decimal number', category: 'Basics' },
  { id: 'boolean', label: 'Yes / no', category: 'Basics' },
  { id: 'oneOf', label: 'Pick from my list', category: 'Basics' },
  { id: 'color', label: 'Colour (hex)', category: 'Basics' },

  { id: 'fullName', label: 'Full name', category: 'People' },
  { id: 'firstName', label: 'First name', category: 'People' },
  { id: 'lastName', label: 'Last name', category: 'People' },
  { id: 'age', label: 'Age', category: 'People' },
  { id: 'gender', label: 'Gender', category: 'People' },
  { id: 'prefix', label: 'Title (Mr, Ms…)', category: 'People' },
  { id: 'jobTitle', label: 'Job title', category: 'People' },
  { id: 'jobArea', label: 'Job area', category: 'People' },
  { id: 'company', label: 'Company', category: 'People' },
  { id: 'bio', label: 'Short bio', category: 'People' },

  { id: 'email', label: 'Email', category: 'Contact' },
  { id: 'phone', label: 'Phone', category: 'Contact' },
  { id: 'userName', label: 'Username', category: 'Contact' },
  { id: 'url', label: 'Website', category: 'Contact' },
  { id: 'avatar', label: 'Profile picture URL', category: 'Contact' },

  { id: 'streetAddress', label: 'Street address', category: 'Places' },
  { id: 'street', label: 'Street name', category: 'Places' },
  { id: 'city', label: 'City', category: 'Places' },
  { id: 'state', label: 'State', category: 'Places' },
  { id: 'zipCode', label: 'Postcode', category: 'Places' },
  { id: 'country', label: 'Country', category: 'Places' },
  { id: 'countryCode', label: 'Country code', category: 'Places' },
  { id: 'latitude', label: 'Latitude', category: 'Places' },
  { id: 'longitude', label: 'Longitude', category: 'Places' },
  { id: 'timeZone', label: 'Time zone', category: 'Places' },

  { id: 'price', label: 'Price', category: 'Money' },
  { id: 'amount', label: 'Amount', category: 'Money' },
  { id: 'currencyCode', label: 'Currency code', category: 'Money' },
  { id: 'currencyName', label: 'Currency name', category: 'Money' },
  { id: 'creditCardNumber', label: 'Card number (test)', category: 'Money' },
  { id: 'creditCardCVV', label: 'Card CVV (test)', category: 'Money' },
  { id: 'iban', label: 'IBAN', category: 'Money' },
  { id: 'bic', label: 'SWIFT / BIC', category: 'Money' },
  { id: 'accountName', label: 'Account name', category: 'Money' },

  { id: 'productName', label: 'Product name', category: 'Shop' },
  { id: 'productDescription', label: 'Product description', category: 'Shop' },
  { id: 'productCategory', label: 'Product category', category: 'Shop' },
  { id: 'productMaterial', label: 'Material', category: 'Shop' },
  { id: 'department', label: 'Department', category: 'Shop' },
  { id: 'sku', label: 'SKU', category: 'Shop' },
  { id: 'isbn', label: 'ISBN', category: 'Shop' },

  { id: 'recentDate', label: 'Recent date', category: 'Dates' },
  { id: 'pastDate', label: 'Past date', category: 'Dates' },
  { id: 'futureDate', label: 'Future date', category: 'Dates' },
  { id: 'birthdate', label: 'Birthday', category: 'Dates' },
  { id: 'time', label: 'Time of day', category: 'Dates' },

  { id: 'domain', label: 'Domain', category: 'Internet' },
  { id: 'ipv4', label: 'IPv4 address', category: 'Internet' },
  { id: 'ipv6', label: 'IPv6 address', category: 'Internet' },
  { id: 'mac', label: 'MAC address', category: 'Internet' },
  { id: 'userAgent', label: 'Browser user agent', category: 'Internet' },
  { id: 'password', label: 'Password', category: 'Internet' },
  { id: 'fileName', label: 'File name', category: 'Internet' },
  { id: 'mimeType', label: 'File type (MIME)', category: 'Internet' },

  { id: 'word', label: 'Word', category: 'Text' },
  { id: 'words', label: 'A few words', category: 'Text' },
  { id: 'sentence', label: 'Sentence', category: 'Text' },
  { id: 'paragraph', label: 'Paragraph', category: 'Text' },
  { id: 'slug', label: 'URL slug', category: 'Text' },

  { id: 'dish', label: 'Dish', category: 'Fun' },
  { id: 'ingredient', label: 'Ingredient', category: 'Fun' },
  { id: 'songName', label: 'Song', category: 'Fun' },
  { id: 'artist', label: 'Artist', category: 'Fun' },
  { id: 'musicGenre', label: 'Music genre', category: 'Fun' },
  { id: 'animal', label: 'Animal', category: 'Fun' },
  { id: 'vehicle', label: 'Car', category: 'Fun' },
];

export const typeLabel = (t: FieldType) => FIELD_TYPES.find((x) => x.id === t)?.label ?? t;

/** Types that take a min / max (and decimals). */
export const NUMERIC: FieldType[] = ['integer', 'float', 'price', 'amount', 'age'];
export const DECIMALS: FieldType[] = ['float', 'price', 'amount'];

export type FieldConfig = { min?: number; max?: number; decimals?: number; list?: string; blank?: number };

export type FieldDef = {
  id: string;
  name: string;
  type: FieldType;
  config: FieldConfig;
  /** A group of fields (an object), or a list of them when isArray. */
  isNested?: boolean;
  nestedFields?: FieldDef[];
  /** Several values (or objects) in a list. */
  isArray?: boolean;
  arrayCount?: number;
};

const num = (v: number | undefined, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

export function generateValue(f: Faker, type: FieldType, c: FieldConfig, row: number): unknown {
  switch (type) {
    case 'rowNumber': return row + 1;
    case 'uuid': return f.string.uuid();
    case 'boolean': return f.datatype.boolean();
    case 'integer': {
      const min = num(c.min, 0), max = num(c.max, 1000);
      return f.number.int({ min: Math.min(min, max), max: Math.max(min, max) });
    }
    case 'age': {
      const min = num(c.min, 18), max = num(c.max, 80);
      return f.number.int({ min: Math.min(min, max), max: Math.max(min, max) });
    }
    case 'float':
    case 'price':
    case 'amount': {
      const min = num(c.min, type === 'float' ? 0 : 1), max = num(c.max, type === 'float' ? 100 : 500);
      return f.number.float({ min: Math.min(min, max), max: Math.max(min, max), fractionDigits: Math.max(0, Math.min(6, num(c.decimals, 2))) });
    }
    case 'oneOf': {
      const items = (c.list ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      return items.length ? f.helpers.arrayElement(items) : '';
    }
    case 'color': return f.color.rgb();

    case 'firstName': return f.person.firstName();
    case 'lastName': return f.person.lastName();
    case 'fullName': return f.person.fullName();
    case 'gender': return f.person.sex();
    case 'prefix': return f.person.prefix();
    case 'jobTitle': return f.person.jobTitle();
    case 'jobArea': return f.person.jobArea();
    case 'bio': return f.person.bio();
    case 'company': return f.company.name();

    case 'email': return f.internet.email().toLowerCase();
    case 'phone': return f.phone.number();
    case 'userName': return f.internet.username();
    case 'url': return f.internet.url();
    case 'avatar': return f.image.avatar();

    case 'street': return f.location.street();
    case 'streetAddress': return f.location.streetAddress();
    case 'city': return f.location.city();
    case 'state': return f.location.state();
    case 'country': return f.location.country();
    case 'countryCode': return f.location.countryCode();
    case 'zipCode': return f.location.zipCode();
    case 'timeZone': return f.location.timeZone();
    case 'latitude': return f.location.latitude();
    case 'longitude': return f.location.longitude();

    case 'currencyCode': return f.finance.currencyCode();
    case 'currencyName': return f.finance.currencyName();
    case 'creditCardNumber': return f.finance.creditCardNumber();
    case 'creditCardCVV': return f.finance.creditCardCVV();
    case 'iban': return f.finance.iban();
    case 'bic': return f.finance.bic();
    case 'accountName': return f.finance.accountName();

    case 'productName': return f.commerce.productName();
    case 'productDescription': return f.commerce.productDescription();
    case 'productCategory':
    case 'department': return f.commerce.department();
    case 'productMaterial': return f.commerce.productMaterial();
    case 'isbn': return f.commerce.isbn();
    case 'sku': return f.string.alphanumeric({ length: 8, casing: 'upper' });

    case 'pastDate': return f.date.past({ years: 3 }).toISOString().slice(0, 10);
    case 'futureDate': return f.date.future({ years: 2 }).toISOString().slice(0, 10);
    case 'recentDate': return f.date.recent({ days: 30 }).toISOString();
    case 'birthdate': return f.date.birthdate({ mode: 'age', min: 18, max: 80 }).toISOString().slice(0, 10);
    case 'time': return `${String(f.number.int({ min: 0, max: 23 })).padStart(2, '0')}:${String(f.number.int({ min: 0, max: 59 })).padStart(2, '0')}`;

    case 'domain': return f.internet.domainName();
    case 'ipv4': return f.internet.ipv4();
    case 'ipv6': return f.internet.ipv6();
    case 'mac': return f.internet.mac();
    case 'userAgent': return f.internet.userAgent();
    case 'password': return f.internet.password({ length: 14 });
    case 'fileName': return f.system.fileName();
    case 'mimeType': return f.system.mimeType();

    case 'word': return f.lorem.word();
    case 'words': return f.lorem.words({ min: 2, max: 4 });
    case 'sentence': return f.lorem.sentence();
    case 'paragraph': return f.lorem.paragraph();
    case 'slug': return f.lorem.slug();

    case 'dish': return f.food.dish();
    case 'ingredient': return f.food.ingredient();
    case 'songName': return f.music.songName();
    case 'musicGenre': return f.music.genre();
    case 'artist': return f.music.artist();
    case 'animal': return f.animal.type();
    case 'vehicle': return f.vehicle.vehicle();

    default: return null;
  }
}

export function generateRecord(f: Faker, fields: FieldDef[], row: number): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  const used = new Map<string, number>();
  for (const field of fields) {
    // keep keys unique so a repeated name doesn't silently overwrite a column
    const base = field.name.trim() || 'field';
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    const key = n ? `${base}_${n + 1}` : base;

    const one = () => (field.isNested && field.nestedFields ? generateRecord(f, field.nestedFields, row) : generateValue(f, field.type, field.config, row));
    if (field.isArray) {
      record[key] = Array.from({ length: Math.max(0, Math.min(50, field.arrayCount ?? 2)) }, one);
    } else {
      const blank = field.config.blank ?? 0;
      record[key] = !field.isNested && blank > 0 && f.number.int({ min: 1, max: 100 }) <= blank ? null : one();
    }
  }
  return record;
}
