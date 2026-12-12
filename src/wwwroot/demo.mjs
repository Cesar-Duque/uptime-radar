export function demo(now) {
  const time = Math.floor(now / 60000) * 60000;
  const services = [
    "GitPulse",
    "DevTools Hub",
    "API de pedidos",
    "Checkout",
    "Autenticação",
  ].map((name, i) => ({
    name,
    url: [
      "cesar-duque.github.io/gitpulse/",
      "cesar-duque.github.io/devtools-hub/",
      "api.example.org/orders",
      "checkout.example.org",
      "auth.example.org",
    ][i],
    samples: Array.from({ length: 1440 }, (_, j) => {
      const age = 1439 - j;
      const outage =
        (i === 2 && age < 7) ||
        (i === 3 && age >= 22 && age < 27) ||
        (i === 4 && age > 360 && age < 364) ||
        (i === 2 && age > 90 && age < 95);
      return {
        at: new Date(time - age * 60000).toISOString(),
        code: outage ? 503 : 200,
        ms: Math.round(
          73 +
            35 * i +
            Math.sin(j / 8 + i) * 20 +
            Math.cos(j * 0.3) * 12 +
            ((j * 23 + i) % 27) +
            (j % 53 < 4 ? 105 : 0),
        ),
      };
    }),
  }));
  return { interval: 60, services };
}
