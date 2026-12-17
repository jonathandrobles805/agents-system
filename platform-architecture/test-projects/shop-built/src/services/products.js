const productsRepo = require('../db/products-repo');

function list() {
  return productsRepo.listProducts();
}

module.exports = { list };
