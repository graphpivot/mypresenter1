// Operators set this ceiling on the server; clients may only approve bounded increments.
export function maxJobTokens() {
  const value=Number(process.env.MAX_JOB_TOKENS || 1000000);
  if(!Number.isSafeInteger(value)||value<150000||value>10000000)throw new Error('MAX_JOB_TOKENS muss zwischen 150000 und 10000000 liegen.');
  return value;
}
export const budgetIncrement=100000;
