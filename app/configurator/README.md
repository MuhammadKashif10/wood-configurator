# Wood Configurator App Structure

This folder contains server and shared modules for the custom wood product configurator.

- `db/`: MySQL database access for dynamic pricing data.
- `pricing/`: Server-side pricing lookup services.
- `validation/`: Shared configurator validation rules.
- `admin/`: CSV import and database replacement services.

Pricing CSV imports use the canonical production columns documented in
`pricing/README.md`.
