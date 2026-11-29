# Step 2: Demand forecasting dashboard and API verification

Two web clients are present in this repository. Both now have a forecast page:
- `frontend`: `/operations/forecast` (linked from operations overview for KPI roles)
- `web`: `/dashboard/forecast` (linked from coordinator dashboard)

The endpoint is `GET /api/v1/reports/demand-forecast?historyDays=30&forecastDays=7`.
It requires an authenticated account with the `KpiViewer` policy. The UI does not bypass API authorization.

## Test checklist
1. Start SQL Server and the ASP.NET API using the existing README setup.
2. Run `dotnet build` and `dotnet test` from the backend solution.
3. Start the frontend (`npm install`, `npm run dev`) and log in as an authorized coordinator.
4. Open the demand forecast page and confirm the API returns HTTP 200 with `categories`.
5. Change history and forecast windows and verify updated values.
6. Check no-data behavior, unauthenticated HTTP 401, and unauthorized HTTP 403.
7. Check invalid `historyDays=1` returns HTTP 400.
8. Capture screenshots of the forecast and Swagger response for the coursework report.

Forecasts are simple statistical estimates, not trained ML or automated resource allocation. They use the request categories supported by the existing backend (water is not a distinct category).
