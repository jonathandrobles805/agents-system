async function charge(cardToken, amountCents) {
  const response = await fetch('https://api.stripe.com/v1/charges', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` },
    body: new URLSearchParams({ amount: String(amountCents), currency: 'usd', source: cardToken }),
  });
  if (!response.ok) throw new Error('payment failed');
  return response.json();
}

module.exports = { charge };
