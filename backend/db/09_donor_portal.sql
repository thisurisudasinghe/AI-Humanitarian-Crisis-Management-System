
-- SAFEWAY: Donor portal schema upgrade
-- Additive and re-runnable.
-- Uses the database selected by the caller.

SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
GO

IF COL_LENGTH(N'don.donations', N'campaign_id') IS NULL
    ALTER TABLE [don].[donations]
        ADD [campaign_id] uniqueidentifier NULL;

IF COL_LENGTH(N'don.donations', N'category') IS NULL
    ALTER TABLE [don].[donations]
        ADD [category] nvarchar(80) NULL;

IF COL_LENGTH(N'don.donations', N'unit') IS NULL
    ALTER TABLE [don].[donations]
        ADD [unit] nvarchar(80) NULL;

IF COL_LENGTH(N'don.donations', N'location_text') IS NULL
    ALTER TABLE [don].[donations]
        ADD [location_text] nvarchar(300) NULL;

IF COL_LENGTH(N'don.donations', N'latitude') IS NULL
    ALTER TABLE [don].[donations]
        ADD [latitude] float NULL;

IF COL_LENGTH(N'don.donations', N'longitude') IS NULL
    ALTER TABLE [don].[donations]
        ADD [longitude] float NULL;

IF COL_LENGTH(N'don.donations', N'delivery_method') IS NULL
    ALTER TABLE [don].[donations]
        ADD [delivery_method] nvarchar(80) NULL;

IF COL_LENGTH(N'don.donations', N'idempotency_key') IS NULL
    ALTER TABLE [don].[donations]
        ADD [idempotency_key] nvarchar(100) NULL;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys
    WHERE name = N'FK_donations_campaigns_portal'
      AND parent_object_id = OBJECT_ID(N'don.donations')
)
BEGIN
    ALTER TABLE [don].[donations] WITH CHECK
        ADD CONSTRAINT [FK_donations_campaigns_portal]
        FOREIGN KEY ([campaign_id])
        REFERENCES [don].[campaigns] ([id])
        ON DELETE NO ACTION;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_donations_campaign_id'
      AND object_id = OBJECT_ID(N'don.donations')
)
BEGIN
    CREATE INDEX [IX_donations_campaign_id]
        ON [don].[donations] ([campaign_id]);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UX_donations_idempotency_key'
      AND object_id = OBJECT_ID(N'don.donations')
)
BEGIN
    CREATE UNIQUE INDEX [UX_donations_idempotency_key]
        ON [don].[donations] ([idempotency_key])
        WHERE [idempotency_key] IS NOT NULL;
END;
GO

IF OBJECT_ID(N'don.donation_items', N'U') IS NULL
BEGIN
    CREATE TABLE [don].[donation_items] (
        [id] uniqueidentifier NOT NULL,
        [donation_id] uniqueidentifier NOT NULL,
        [name] nvarchar(200) NOT NULL,
        [category] nvarchar(80) NULL,
        [quantity] int NOT NULL,
        [unit] nvarchar(80) NULL,
        [item_condition] nvarchar(100) NULL,
        [notes] nvarchar(500) NULL,
        [expiry_date] datetime2 NULL,
        [packaging] nvarchar(200) NULL,
        [created_at] datetime2 NOT NULL,
        [updated_at] datetime2 NULL,

        CONSTRAINT [PK_donation_items]
            PRIMARY KEY ([id])
    );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys
    WHERE name = N'FK_donation_items_donations'
      AND parent_object_id = OBJECT_ID(N'don.donation_items')
)
BEGIN
    ALTER TABLE [don].[donation_items] WITH CHECK
        ADD CONSTRAINT [FK_donation_items_donations]
        FOREIGN KEY ([donation_id])
        REFERENCES [don].[donations] ([id])
        ON DELETE CASCADE;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_donation_items_donation_id'
      AND object_id = OBJECT_ID(N'don.donation_items')
)
BEGIN
    CREATE INDEX [IX_donation_items_donation_id]
        ON [don].[donation_items] ([donation_id]);
END;
GO

-- Link donor profiles to registered user accounts.
IF COL_LENGTH(N'don.donors', N'user_id') IS NULL
BEGIN
    ALTER TABLE [don].[donors]
        ADD [user_id] uniqueidentifier NULL;
END;
GO

-- Prevent duplicate donor account associations.
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_donors_user_id'
      AND object_id = OBJECT_ID(N'don.donors')
)
BEGIN
    CREATE UNIQUE INDEX [IX_donors_user_id]
        ON [don].[donors] ([user_id])
        WHERE [user_id] IS NOT NULL;
END;
GO

-- Enforce positive donation item quantities.
IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_donation_items_quantity'
      AND parent_object_id = OBJECT_ID(N'don.donation_items')
)
BEGIN
    ALTER TABLE [don].[donation_items] WITH CHECK
        ADD CONSTRAINT [CK_donation_items_quantity]
        CHECK ([quantity] > 0);
END;
GO

-- Validate donation latitude.
IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_donations_latitude'
      AND parent_object_id = OBJECT_ID(N'don.donations')
)
BEGIN
    ALTER TABLE [don].[donations] WITH CHECK
        ADD CONSTRAINT [CK_donations_latitude]
        CHECK ([latitude] IS NULL OR
              ([latitude] >= -90 AND [latitude] <= 90));
END;
GO

-- Validate donation longitude.
IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_donations_longitude'
      AND parent_object_id = OBJECT_ID(N'don.donations')
)
BEGIN
    ALTER TABLE [don].[donations] WITH CHECK
        ADD CONSTRAINT [CK_donations_longitude]
        CHECK ([longitude] IS NULL OR
              ([longitude] >= -180 AND [longitude] <= 180));
END;
GO

PRINT 'Donor portal schema upgrade completed.';
GO
