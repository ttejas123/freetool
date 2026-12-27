/*
 * Realistic sample values from the Random Data Generator's makers (Faker, English), chosen by a
 * field's name and format. Used by schema sample data; values that a format would reject are
 * never returned (formats with their own exact rules fall back to the schema sampler).
 */
import type { FieldType } from '@/tools/random-data/generators';

const BY_FORMAT: Record<string, FieldType> = { email: 'email', uri: 'url', url: 'url', uuid: 'uuid', ipv4: 'ipv4', ipv6: 'ipv6', hostname: 'domain' };

const BY_NAME: [RegExp, FieldType][] = [
  [/^(first_?name|given_?name|forename)$/i, 'firstName'],
  [/^(last_?name|surname|family_?name)$/i, 'lastName'],
  [/^(full_?name|name|display_?name|contact_?name|author|owner)$/i, 'fullName'],
  [/e_?mail/i, 'email'],
  [/phone|mobile|tel$/i, 'phone'],
  [/^(user_?name|login|handle)$/i, 'userName'],
  [/^(company|organization|organisation|employer)/i, 'company'],
  [/^(job_?title|title|role|position)$/i, 'jobTitle'],
  [/^(street|address|address_?line_?1|street_?address)$/i, 'streetAddress'],
  [/^city|town$/i, 'city'],
  [/^(state|province|region)$/i, 'state'],
  [/^country_?code$/i, 'countryCode'],
  [/^country$/i, 'country'],
  [/^(zip|zip_?code|postal_?code|postcode)$/i, 'zipCode'],
  [/^(website|homepage|url|link)$/i, 'url'],
  [/avatar|photo|picture|image/i, 'avatar'],
  [/^(currency|currency_?code)$/i, 'currencyCode'],
  [/^(product|product_?name|item_?name)$/i, 'productName'],
  [/^(category|department)$/i, 'department'],
  [/^(description|bio|about|summary)$/i, 'sentence'],
  [/^(color|colour)$/i, 'color'],
  [/^(sku|product_?code)$/i, 'sku'],
  [/^(ip|ip_?address)$/i, 'ipv4'],
  [/^(user_?agent)$/i, 'userAgent'],
  [/^(file_?name|filename)$/i, 'fileName'],
  [/^(mime|mime_?type|content_?type)$/i, 'mimeType'],
  [/^(slug)$/i, 'slug'],
  [/^(timezone|time_?zone|tz)$/i, 'timeZone'],
  [/^(iban)$/i, 'iban'],
];

const NUM_BY_NAME: [RegExp, FieldType][] = [
  [/^age$/i, 'age'],
  [/^(price|cost|amount|total|subtotal)$/i, 'price'],
  [/^(lat|latitude)$/i, 'latitude'],
  [/^(lng|lon|long|longitude)$/i, 'longitude'],
];

/** Loads Faker and returns a `fake` function for sampleFromSchema. */
export const loadFaker = async (seed = 1) => {
  const [{ faker }, gen] = await Promise.all([import('@faker-js/faker/locale/en_US'), import('@/tools/random-data/generators')]);
  faker.seed(seed);
  return ({ key, format, type, row }: { key: string; format?: string; type: string; row: number }): unknown => {
    if (type === 'string') {
      if (format && !BY_FORMAT[format]) return undefined; // date-time etc.: the sampler's exact values
      const t = (format && BY_FORMAT[format]) || BY_NAME.find(([re]) => re.test(key))?.[1];
      if (!t) return undefined;
      const v = gen.generateValue(faker, t, {}, row);
      return typeof v === 'string' ? v : v === undefined || v === null ? undefined : String(v);
    }
    if (type === 'number' || type === 'integer') {
      const t = NUM_BY_NAME.find(([re]) => re.test(key))?.[1];
      if (!t) return undefined;
      const v = Number(gen.generateValue(faker, t, {}, row));
      return Number.isFinite(v) ? v : undefined;
    }
    return undefined;
  };
};
