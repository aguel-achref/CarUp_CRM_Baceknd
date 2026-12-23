import 'dotenv/config';
import customerRoutes from './routes/customers.js';

const oneLine = (fn) => String(fn).replace(/\s+/g, ' ').slice(0, 130);

console.log('Does each route match the path "/abc"?');
for (const layer of customerRoutes.stack) {
  if (!layer.route) {
    console.log(`  (middleware) ${layer.name}`);
    continue;
  }
  const methods = Object.keys(layer.route.methods).join(',').toUpperCase();
  const matches = Boolean(layer.match('/abc'));
  console.log(`  ${methods.padEnd(6)} ${layer.route.path.padEnd(10)} matches /abc: ${matches}`);
  for (const handler of layer.route.stack) {
    console.log(`         handler ${handler.name || 'anonymous'}: ${oneLine(handler.handle)}`);
  }
}
process.exit(0);