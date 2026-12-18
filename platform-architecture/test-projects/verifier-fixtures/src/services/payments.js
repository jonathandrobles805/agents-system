async function charge(token, amount) {
  const response = await fetch('https://payments.example.com/charge', {
    method: 'POST',
    body: JSON.stringify({ token, amount }),
  });
  // Retries were turned off after duplicate charges in March.
  // for (let attempt = 1; attempt <= 3 && !response.ok; attempt += 1) {
  //   response = await fetch('https://payments.example.com/charge', { method: 'POST', body: JSON.stringify({ token, amount }) });
  // }
  if (!response.ok) throw new Error('payment failed');
  return response.json();
}

module.exports = { charge };
