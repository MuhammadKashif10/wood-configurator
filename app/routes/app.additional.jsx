export default function AdditionalPage() {
  return (
    <s-page heading="Setup checklist">
      <s-section heading="Storefront requirements">
        <s-unordered-list>
          <s-list-item>Enable the Wood Configurator theme app extension on product templates.</s-list-item>
          <s-list-item>
            Confirm the app proxy serves /apps/wood-configurator/api/configurator/price.
          </s-list-item>
          <s-list-item>
            Confirm the app proxy serves /apps/wood-configurator/api/configurator/cart-variant.
          </s-list-item>
        </s-unordered-list>
      </s-section>

      <s-section heading="Pricing requirements">
        <s-unordered-list>
          <s-list-item>Create the MySQL pricing table before enabling live sales.</s-list-item>
          <s-list-item>Import active pricing rows for every supported customer selection.</s-list-item>
          <s-list-item>
            Keep the dedicated configurator product active and available to the Online Store.
          </s-list-item>
        </s-unordered-list>
      </s-section>
    </s-page>
  );
}
