import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }) => {
  await authenticate.admin(request);

  return null;
};

export default function Index() {
  return (
    <s-page heading="Wood Configurator">
      <s-section heading="Dashboard">
        <s-stack direction="block" gap="base">
          <s-paragraph>
            The storefront configurator prices custom wood orders from the configured
            MySQL pricing table, prepares an exact-price Shopify variant, and adds the
            configured item to cart with line item properties.
          </s-paragraph>
          <s-unordered-list>
            <s-list-item>Use the Pricing import page to replace configurator prices.</s-list-item>
            <s-list-item>Keep the theme app extension enabled on product templates.</s-list-item>
            <s-list-item>
              Keep the app proxy mapped to /apps/wood-configurator for storefront pricing.
            </s-list-item>
          </s-unordered-list>
        </s-stack>
      </s-section>

      <s-section heading="Operational status">
        <s-stack direction="block" gap="base">
          <s-box padding="base" borderWidth="base" borderRadius="base">
            <s-heading>Pricing source</s-heading>
            <s-paragraph>MySQL table configured by MYSQL_PRICING_TABLE.</s-paragraph>
          </s-box>
          <s-box padding="base" borderWidth="base" borderRadius="base">
            <s-heading>Cart pricing</s-heading>
            <s-paragraph>
              Signed price tokens are verified before a Shopify cart variant is created or reused.
            </s-paragraph>
          </s-box>
        </s-stack>
      </s-section>

      <s-section slot="aside" heading="Quick links">
        <s-unordered-list>
          <s-list-item>
            <s-link href="/app/pricing-import">Pricing import</s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="/app/additional">Setup checklist</s-link>
          </s-list-item>
        </s-unordered-list>
      </s-section>
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
