const providerNames={openai:'OpenAI',anthropic:'Anthropic',deepseek:'DeepSeek'};
export const transactionDetailFields='Dates, merchants, categories, amounts and currencies, transaction types, accounts, notes and sources.';

export function providerSharingNotice(provider:keyof typeof providerNames) {
  return `Run analysis sends selected transaction totals and summaries to ${providerNames[provider]}. It can also send merchant summaries and individual transactions, including account names and notes, if you include them. Provider charges may apply.`;
}
