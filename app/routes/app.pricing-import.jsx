import { useActionData, useNavigation } from "react-router";

import { replacePricingFromCsv } from "../configurator/admin/csv-pricing-import.server.js";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }) => {
  await authenticate.admin(request);

  return null;
};

export const action = async ({ request }) => {
  await authenticate.admin(request);

  const formData = await request.formData();
  const password = String(formData.get("password") || "");
  const csvFile = formData.get("csv");

  // eslint-disable-next-line no-undef
  if (!process.env.CONFIGURATOR_ADMIN_PASSWORD) {
    return {
      ok: false,
      errors: ["CONFIGURATOR_ADMIN_PASSWORD is not configured."],
    };
  }

  // eslint-disable-next-line no-undef
  if (password !== process.env.CONFIGURATOR_ADMIN_PASSWORD) {
    return {
      ok: false,
      errors: ["Invalid import password."],
    };
  }

  if (!(csvFile instanceof File) || csvFile.size === 0) {
    return {
      ok: false,
      errors: ["Upload a non-empty CSV file."],
    };
  }

  if (csvFile.size > 5 * 1024 * 1024) {
    return {
      ok: false,
      errors: ["CSV file must be 5 MB or smaller."],
    };
  }

  const content = await csvFile.text();

  return replacePricingFromCsv(content);
};

export default function PricingImportPage() {
  const actionData = useActionData();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  return (
    <s-page heading="Pricing import">
      <s-section heading="Replace pricing table">
        <s-paragraph>
          Upload a validated CSV to replace the full configurator pricing table.
        </s-paragraph>

        <s-form method="post" encType="multipart/form-data">
          <s-stack direction="block" gap="base">
            <s-text-field
              label="Import password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
            <s-file-input label="Pricing CSV" name="csv" accept=".csv,text/csv" required />
            <s-button type="submit" variant="primary" {...(isSubmitting ? { loading: true } : {})}>
              Replace pricing
            </s-button>
          </s-stack>
        </s-form>

        {actionData?.ok && (
          <s-banner tone="success" heading="Pricing table replaced">
            <s-paragraph>{actionData.importedCount} pricing rows were imported.</s-paragraph>
          </s-banner>
        )}

        {actionData && !actionData.ok && (
          <s-banner tone="critical" heading="Import failed">
            <s-unordered-list>
              {actionData.errors.slice(0, 20).map((error) => (
                <s-list-item key={error}>{error}</s-list-item>
              ))}
            </s-unordered-list>
            {actionData.errors.length > 20 && (
              <s-paragraph>
                Showing first 20 errors. Fix the CSV and upload again.
              </s-paragraph>
            )}
          </s-banner>
        )}
      </s-section>

      <s-section slot="aside" heading="Required CSV columns">
        <s-unordered-list>
          <s-list-item>material_type</s-list-item>
          <s-list-item>product_type</s-list-item>
          <s-list-item>hardware</s-list-item>
          <s-list-item>thickness_key</s-list-item>
          <s-list-item>depth_bucket</s-list-item>
          <s-list-item>width_inches</s-list-item>
          <s-list-item>price_cents</s-list-item>
          <s-list-item>currency</s-list-item>
          <s-list-item>active</s-list-item>
        </s-unordered-list>
      </s-section>
    </s-page>
  );
}
