-- CreateIndex
CREATE INDEX "blocks_page_id_order_idx" ON "blocks"("page_id", "order");

-- CreateIndex
CREATE INDEX "calendar_events_workspace_id_start_at_idx" ON "calendar_events"("workspace_id", "start_at");

-- CreateIndex
CREATE INDEX "calendar_events_page_id_idx" ON "calendar_events"("page_id");

-- CreateIndex
CREATE INDEX "comment_mentions_user_id_idx" ON "comment_mentions"("user_id");

-- CreateIndex
CREATE INDEX "comments_page_id_row_id_idx" ON "comments"("page_id", "row_id");

-- CreateIndex
CREATE INDEX "comments_row_id_idx" ON "comments"("row_id");

-- CreateIndex
CREATE INDEX "database_properties_database_id_idx" ON "database_properties"("database_id");

-- CreateIndex
CREATE INDEX "database_rows_database_id_order_idx" ON "database_rows"("database_id", "order");

-- CreateIndex
CREATE INDEX "database_values_property_id_idx" ON "database_values"("property_id");

-- CreateIndex
CREATE INDEX "database_views_database_id_idx" ON "database_views"("database_id");

-- CreateIndex
CREATE INDEX "favorites_page_id_idx" ON "favorites"("page_id");

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "pages_workspace_id_parent_id_idx" ON "pages"("workspace_id", "parent_id");

-- CreateIndex
CREATE INDEX "pages_parent_id_idx" ON "pages"("parent_id");

-- CreateIndex
CREATE INDEX "pages_created_by_id_idx" ON "pages"("created_by_id");

-- CreateIndex
CREATE INDEX "password_resets_user_id_idx" ON "password_resets"("user_id");

-- CreateIndex
CREATE INDEX "workspace_members_user_id_idx" ON "workspace_members"("user_id");
