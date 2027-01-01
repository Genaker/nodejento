const { Feature } = require('./Feature');
const { NotAnswered } = require('./errors');

/** The currencies of a store and their rates (Magento_Directory, Magento_CurrencySymbol). */
class Currencies extends Feature {
  /** What `currency` gives: the base and the display currency, the allowed ones, the rates from the base. */
  async info(store) {
    const [base, shown, allowed] = await Promise.all([
      this.config('currency/options/base', store, 'USD'),
      this.config('currency/options/default', store, 'USD'),
      this.config('currency/options/allow', store, 'USD,EUR'),
    ]);
    const codes = String(allowed ?? '').split(',');
    const rates = await this.rates(base);
    return {
      base_currency_code: base,
      base_currency_symbol: await this.symbol(base, store),
      default_display_currency_code: shown,
      default_display_currency_symbol: await this.symbol(shown, store),
      available_currency_codes: codes,
      exchange_rates: codes.map((code) => {
        // Magento answers "false" for a rate it does not have, which is no number.
        if (code !== base && !rates.has(code)) throw new NotAnswered(`no rate from ${base} to ${code}`);
        return { currency_to: code, rate: code === base ? 1 : rates.get(code) };
      }),
    };
  }

  /** Map(currency => rate) from `base`, as the admin saved them. */
  async rates(base) {
    const rows = await this.db.select('SELECT currency_to, rate FROM directory_currency_rate WHERE currency_from = :base', { base });
    return new Map(rows.map((row) => [row.currency_to, Number(row.rate)]));
  }

  /** The symbol the admin set for the currency, or the English one: GraphQL does not follow the store's language. */
  async symbol(code, store) {
    const custom = await this.config('currency/options/customsymbol', store);
    if (custom) {
      let symbols;
      try {
        symbols = JSON.parse(custom);
      } catch {
        throw new NotAnswered('custom currency symbols');
      }
      if (symbols?.[code]) return symbols[code];
    }
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: code }).formatToParts(0).find((part) => part.type === 'currency').value;
    } catch {
      throw new NotAnswered(`currency ${code}`);
    }
  }
}

module.exports = { Currencies };
