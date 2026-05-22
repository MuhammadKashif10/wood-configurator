import { configuratorDebug, configuratorError, configuratorWarn } from "../logging.server.js";

const DEFAULT_HANDLE = "wood-configurator-custom-order";
const DEFAULT_TITLE = "Wood Configurator Custom Order";

const gidToNumericId = (gid) => String(gid).split("/").pop();

const assertNoUserErrors = (errors, fallbackMessage) => {
  if (errors?.length) {
    throw new Error(errors.map((error) => error.message).join("; "));
  }

  if (fallbackMessage) {
    throw new Error(fallbackMessage);
  }
};

const getProductHandle = () => process.env.CONFIGURATOR_PRODUCT_HANDLE || DEFAULT_HANDLE;
const getProductTitle = () => process.env.CONFIGURATOR_PRODUCT_TITLE || DEFAULT_TITLE;

const variantOptionValue = (price) => `${price.currency}-${price.cents}`;
const centsFromAmount = (amount) => Math.round(Number(amount) * 100);
const priceAmountFromCents = (price) => (Number(price.cents) / 100).toFixed(2);
const assertValidConfiguredPrice = (price) => {
  if (
    !Number.isInteger(Number(price?.cents)) ||
    Number(price.cents) <= 0 ||
    !/^[A-Z]{3}$/.test(String(price?.currency || ""))
  ) {
    throw new Error("Configured price must be a positive cent amount with a valid currency.");
  }

  return {
    ...price,
    cents: Number(price.cents),
    amount: priceAmountFromCents(price),
  };
};
const variantPriceMatches = (variant, price) =>
  Number.isFinite(centsFromAmount(variant?.price)) &&
  centsFromAmount(variant.price) === Number(price.cents);

const readGraphqlJson = async (response, operation) => {
  const json = await response.json();

  if (json.errors?.length) {
    configuratorError(`Configurator Shopify GraphQL ${operation} failed`, {
      errors: json.errors,
    });
    throw new Error(
      json.errors.map((error) => error.message).join("; ") ||
        `Shopify GraphQL ${operation} failed.`,
    );
  }

  return json;
};

const fetchConfiguratorProduct = async (admin) => {
  const response = await admin.graphql(
    `#graphql
      query WoodConfiguratorProduct($handle: String!) {
        productByHandle(handle: $handle) {
          id
          title
          status
          options {
            id
            name
          }
          variants(first: 250) {
            nodes {
              id
              price
              inventoryPolicy
              inventoryItem {
                tracked
              }
              selectedOptions {
                name
                value
              }
            }
          }
        }
      }`,
    {
      variables: {
        handle: getProductHandle(),
      },
    },
  );
  const json = await readGraphqlJson(response, "product fetch");

  configuratorDebug("Configurator product fetch", {
    handle: getProductHandle(),
    found: Boolean(json.data.productByHandle),
    productId: json.data.productByHandle?.id,
    status: json.data.productByHandle?.status,
    variantCount: json.data.productByHandle?.variants?.nodes?.length,
  });

  return json.data.productByHandle;
};

const createConfiguratorProduct = async (admin) => {
  const response = await admin.graphql(
    `#graphql
      mutation WoodConfiguratorProductCreate($product: ProductCreateInput!) {
        productCreate(product: $product) {
          product {
            id
            title
            status
            options {
              id
              name
            }
            variants(first: 10) {
              nodes {
                id
                price
                inventoryPolicy
                inventoryItem {
                  tracked
                }
                selectedOptions {
                  name
                  value
                }
              }
            }
          }
          userErrors {
            field
            message
          }
        }
      }`,
    {
      variables: {
        product: {
          title: getProductTitle(),
          handle: getProductHandle(),
          status: "ACTIVE",
          vendor: "Wood Configurator",
          productType: "Custom Wood Configurator",
          tags: ["wood-configurator", "custom-price"],
          productOptions: [
            {
              name: "Configured price",
              values: [{ name: "placeholder" }],
            },
          ],
        },
      },
    },
  );
  const json = await readGraphqlJson(response, "product create");

  assertNoUserErrors(json.data.productCreate.userErrors);

  configuratorDebug("Configurator product created", {
    productId: json.data.productCreate.product?.id,
    status: json.data.productCreate.product?.status,
  });

  return json.data.productCreate.product;
};

const ensureConfiguratorProduct = async (admin) =>
  (await fetchConfiguratorProduct(admin)) ?? (await createConfiguratorProduct(admin));

const ensureConfiguratorProductActive = async (admin, product) => {
  if (product.status === "ACTIVE") {
    return product;
  }

  const response = await admin.graphql(
    `#graphql
      mutation WoodConfiguratorProductActivate($product: ProductUpdateInput!) {
        productUpdate(product: $product) {
          product {
            id
            title
            status
            options {
              id
              name
            }
            variants(first: 250) {
              nodes {
                id
                price
                inventoryPolicy
                inventoryItem {
                  tracked
                }
                selectedOptions {
                  name
                  value
                }
              }
            }
          }
          userErrors {
            field
            message
          }
        }
      }`,
    {
      variables: {
        product: {
          id: product.id,
          status: "ACTIVE",
        },
      },
    },
  );
  const json = await readGraphqlJson(response, "product activation");

  assertNoUserErrors(json.data.productUpdate.userErrors);

  configuratorDebug("Configurator product active status ensured", {
    productId: json.data.productUpdate.product?.id,
    previousStatus: product.status,
    currentStatus: json.data.productUpdate.product?.status,
  });

  return json.data.productUpdate.product;
};

const fetchOnlineStorePublication = async (admin) => {
  const response = await admin.graphql(
    `#graphql
      query WoodConfiguratorOnlineStorePublication {
        publications(first: 20) {
          nodes {
            id
            name
          }
        }
      }`,
  );
  const json = await readGraphqlJson(response, "publication fetch");

  return json.data.publications.nodes.find((publication) =>
    ["Online Store", "Online store"].includes(publication.name),
  );
};

const ensurePublishedToOnlineStore = async (admin, product) => {
  let publication;

  try {
    publication = await fetchOnlineStorePublication(admin);
  } catch (error) {
    if (/access denied|read_publications|publication/i.test(error.message || "")) {
      throw new Error(
        "Unable to verify Online Store publication. Add read_publications/write_publications scopes and reinstall the app.",
      );
    }

    configuratorWarn("Configurator product Online Store publication check skipped", {
      productId: product.id,
      error: error.message,
    });
    return;
  }

  if (!publication) {
    configuratorDebug("Configurator product Online Store publication not found", {
      productId: product.id,
    });
    return;
  }

  const response = await admin.graphql(
    `#graphql
      mutation WoodConfiguratorPublishProduct($id: ID!, $input: [PublicationInput!]!) {
        publishablePublish(id: $id, input: $input) {
          publishable {
            ... on Product {
              id
            }
          }
          userErrors {
            field
            message
          }
        }
      }`,
    {
      variables: {
        id: product.id,
        input: [{ publicationId: publication.id }],
      },
    },
  );
  const json = await readGraphqlJson(response, "product publication");
  const userErrors = json.data.publishablePublish.userErrors || [];

  if (userErrors.length) {
    const alreadyPublished = userErrors.every((error) =>
      /already.*published|already.*exists/i.test(error.message),
    );

    if (!alreadyPublished) {
      assertNoUserErrors(userErrors);
    }
  }

  configuratorDebug("Configurator product Online Store publication ensured", {
    productId: product.id,
    publicationId: publication.id,
    publicationName: publication.name,
    userErrors,
  });
};

const findVariantForPrice = (product, price) => {
  const optionValue = variantOptionValue(price);

  return product.variants.nodes.find((variant) =>
    variant.selectedOptions.some(
      (option) => option.name === "Configured price" && option.value === optionValue,
    ),
  );
};

const fetchVariantById = async (admin, variantId) => {
  const response = await admin.graphql(
    `#graphql
      query WoodConfiguratorVariant($id: ID!) {
        node(id: $id) {
          ... on ProductVariant {
            id
            price
            inventoryPolicy
            inventoryItem {
              tracked
            }
            selectedOptions {
              name
              value
            }
          }
        }
      }`,
    {
      variables: {
        id: variantId,
      },
    },
  );
  const json = await readGraphqlJson(response, "variant fetch");

  configuratorDebug("Configurator exact price variant existence checked", {
    variantId,
    exists: Boolean(json.data.node),
    inventoryPolicy: json.data.node?.inventoryPolicy,
    inventoryTracked: json.data.node?.inventoryItem?.tracked,
    selectedVariantPrice: json.data.node?.price,
  });

  return json.data.node;
};

const createVariantForPrice = async (admin, product, price) => {
  const shopifyPrice = assertValidConfiguredPrice(price);

  configuratorDebug("Configurator exact price variant create requested", {
    productId: product.id,
    requestedPriceAmount: shopifyPrice.amount,
    requestedPriceCents: shopifyPrice.cents,
    optionValue: variantOptionValue(shopifyPrice),
  });

  const response = await admin.graphql(
    `#graphql
      mutation WoodConfiguratorVariantCreate($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
        productVariantsBulkCreate(productId: $productId, variants: $variants) {
          productVariants {
            id
            price
            inventoryPolicy
            inventoryItem {
              tracked
            }
            selectedOptions {
              name
              value
            }
          }
          userErrors {
            field
            message
          }
        }
      }`,
    {
      variables: {
        productId: product.id,
        variants: [
          {
            price: shopifyPrice.amount,
            inventoryPolicy: "CONTINUE",
            optionValues: [
              {
                optionName: "Configured price",
                name: variantOptionValue(shopifyPrice),
              },
            ],
          },
        ],
      },
    },
  );
  const json = await readGraphqlJson(response, "variant create");

  assertNoUserErrors(json.data.productVariantsBulkCreate.userErrors);

  const variant = json.data.productVariantsBulkCreate.productVariants[0];

  if (!variant) {
    assertNoUserErrors([], "Shopify did not return a created configurator variant.");
  }

  configuratorDebug("Configurator exact price variant created", {
    productId: product.id,
    variantId: variant.id,
    inventoryPolicyBefore: null,
    inventoryPolicyAfter: variant.inventoryPolicy,
    inventoryTracked: variant.inventoryItem?.tracked,
    requestedPriceAmount: shopifyPrice.amount,
    selectedVariantPrice: variant.price,
  });

  const verifiedVariant = await fetchVariantById(admin, variant.id);

  if (!verifiedVariant) {
    throw new Error("Shopify did not return a verified created configurator variant.");
  }

  return verifiedVariant;
};

const updateVariantPrice = async (admin, product, variant, price) => {
  const shopifyPrice = assertValidConfiguredPrice(price);

  configuratorDebug("Configurator exact price variant update requested", {
    productId: product.id,
    variantId: variant.id,
    currentVariantPrice: variant.price,
    requestedPriceAmount: shopifyPrice.amount,
    requestedPriceCents: shopifyPrice.cents,
  });

  const response = await admin.graphql(
    `#graphql
      mutation WoodConfiguratorVariantUpdate($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
        productVariantsBulkUpdate(productId: $productId, variants: $variants) {
          productVariants {
            id
            price
            inventoryPolicy
            inventoryItem {
              tracked
            }
            selectedOptions {
              name
              value
            }
          }
          userErrors {
            field
            message
          }
        }
      }`,
    {
      variables: {
        productId: product.id,
        variants: [
          {
            id: variant.id,
            price: shopifyPrice.amount,
            inventoryPolicy: "CONTINUE",
          },
        ],
      },
    },
  );
  const json = await readGraphqlJson(response, "variant price update");

  assertNoUserErrors(json.data.productVariantsBulkUpdate.userErrors);

  const updatedVariant = json.data.productVariantsBulkUpdate.productVariants[0];

  if (!updatedVariant) {
    assertNoUserErrors([], "Shopify did not return an updated configurator variant.");
  }

  configuratorDebug("Configurator exact price variant updated", {
    productId: product.id,
    variantId: updatedVariant.id,
    inventoryPolicyBefore: variant.inventoryPolicy,
    inventoryPolicyAfter: updatedVariant.inventoryPolicy,
    inventoryTracked: updatedVariant.inventoryItem?.tracked,
    requestedPriceAmount: shopifyPrice.amount,
    selectedVariantPrice: updatedVariant.price,
  });

  const verifiedVariant = await fetchVariantById(admin, updatedVariant.id);

  if (!verifiedVariant) {
    throw new Error("Shopify did not return a verified updated configurator variant.");
  }

  return verifiedVariant;
};

const ensureVariantCanSellWithoutInventory = async (admin, product, variant, price) => {
  if (variant.inventoryPolicy === "CONTINUE") {
    return variant;
  }

  configuratorWarn("Configurator exact price variant had blocking inventory policy", {
    productId: product.id,
    variantId: variant.id,
    inventoryPolicyBefore: variant.inventoryPolicy,
    inventoryTracked: variant.inventoryItem?.tracked,
    requestedPriceAmount: price.amount,
    requestedPriceCents: price.cents,
  });

  const updatedVariant = await updateVariantPrice(admin, product, variant, price);

  if (updatedVariant.inventoryPolicy !== "CONTINUE") {
    configuratorError("Configurator exact price variant inventory policy still blocks checkout", {
      productId: product.id,
      variantId: updatedVariant.id,
      inventoryPolicyBefore: variant.inventoryPolicy,
      inventoryPolicyAfter: updatedVariant.inventoryPolicy,
      inventoryTracked: updatedVariant.inventoryItem?.tracked,
      selectedVariantPrice: updatedVariant.price,
    });
    throw new Error("Unable to prepare configured variant inventory policy for checkout.");
  }

  return updatedVariant;
};

const ensureVariantHasPrice = async (admin, product, variant, price) => {
  let updatedVariant = variant;

  if (variantPriceMatches(updatedVariant, price)) {
    return ensureVariantCanSellWithoutInventory(admin, product, updatedVariant, price);
  }

  configuratorWarn("Configurator exact price variant had wrong Shopify price", {
    productId: product.id,
    variantId: updatedVariant.id,
    currentVariantPrice: updatedVariant.price,
    requestedPriceAmount: price.amount,
    requestedPriceCents: price.cents,
  });

  updatedVariant = await updateVariantPrice(admin, product, updatedVariant, price);

  return ensureVariantCanSellWithoutInventory(admin, product, updatedVariant, price);
};

export const ensureExactPriceVariant = async ({ admin, price }) => {
  const shopifyPrice = assertValidConfiguredPrice(price);
  const product = await ensureConfiguratorProductActive(
    admin,
    await ensureConfiguratorProduct(admin),
  );
  await ensurePublishedToOnlineStore(admin, product);

  const existingVariant = findVariantForPrice(product, shopifyPrice);
  const verifiedExistingVariant = existingVariant
    ? await fetchVariantById(admin, existingVariant.id)
    : null;

  if (existingVariant && !verifiedExistingVariant) {
    configuratorWarn("Configurator exact price variant disappeared before reuse", {
      productId: product.id,
      variantId: existingVariant.id,
      requestedPriceAmount: shopifyPrice.amount,
      requestedPriceCents: shopifyPrice.cents,
    });
  }

  const selectedVariant =
    verifiedExistingVariant ?? (await createVariantForPrice(admin, product, shopifyPrice));
  const variant = await ensureVariantHasPrice(admin, product, selectedVariant, shopifyPrice);

  if (!variantPriceMatches(variant, shopifyPrice)) {
    configuratorError("Configurator exact price variant still has wrong Shopify price", {
      productId: product.id,
      variantId: variant.id,
      selectedVariantPrice: variant.price,
      requestedPriceAmount: shopifyPrice.amount,
      requestedPriceCents: shopifyPrice.cents,
    });
    throw new Error("Unable to prepare exact configured price variant.");
  }

  if (variant.inventoryPolicy !== "CONTINUE") {
    configuratorError("Configurator exact price variant still has blocking inventory policy", {
      productId: product.id,
      variantId: variant.id,
      inventoryPolicy: variant.inventoryPolicy,
      inventoryTracked: variant.inventoryItem?.tracked,
      selectedVariantPrice: variant.price,
    });
    throw new Error("Unable to prepare configured variant for checkout.");
  }

  configuratorDebug("Configurator exact price variant resolved", {
    productId: product.id,
    productStatus: product.status,
    variantSource: verifiedExistingVariant ? "reused" : "created",
    existing: Boolean(verifiedExistingVariant),
    requestedPriceAmount: shopifyPrice.amount,
    requestedPriceCents: shopifyPrice.cents,
    variantId: variant.id,
    variantNumericId: gidToNumericId(variant.id),
    inventoryPolicy: variant.inventoryPolicy,
    inventoryTracked: variant.inventoryItem?.tracked,
    selectedVariantPrice: variant.price,
  });

  return {
    productId: product.id,
    productTitle: product.title,
    variantSource: verifiedExistingVariant ? "reused" : "created",
    variantId: variant.id,
    variantNumericId: gidToNumericId(variant.id),
    selectedVariantPrice: variant.price,
    selectedVariantPriceCents: centsFromAmount(variant.price),
  };
};
