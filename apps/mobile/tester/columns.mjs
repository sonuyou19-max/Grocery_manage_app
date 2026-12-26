/**
 * The real tables, copied from the live database's structure (names and types
 * only, never contents). Asking for a column that is not here fails, as it does
 * for real, so a typo in a select shows up instead of quietly reading nothing.
 *
 * `=` marks a default, `!` a column that must be given.
 */
const T = (s) =>
  Object.fromEntries(
    s
      .trim()
      .split(/\s+/)
      .map((c) => {
        const [, name, must, , def] = /^([a-z_]+)(!)?(=(.*))?$/.exec(c);
        return [name, { must: !!must, def }];
      }),
  );

export const TABLES = {
  households: T('id=uuid name! created_at=now invite_code'),
  household_members: T('household_id! user_id! role=member display_name! joined_at=now'),
  shopping_lists: T('id=uuid household_id! name! store archived=false created_at=now position=0 recipe_id recipe_servings'),
  recipes: T('id=uuid household_id! added_by name! servings minutes source_url items! steps own_words=false created_at=now'),
  list_items: T(
    'id=uuid list_id! name! category=other quantity unit price_cents currency=EUR note checked=false position=0 added_by created_at=now store claimed_by claimed_at item_key bio=false checked_at packs=1',
  ),
  pantry_items: T(
    'id=uuid household_id! name! category=other stock_level=1 avg_purchase_interval_days last_purchased_at predicted_out_at created_at=now item_key display_name sample_count=0 snooze_until keep_stocked=false cadence_days archived_at emptied_at home_list_id',
  ),
  price_entries: T(
    'id=uuid household_id! item_name! store price_cents currency=EUR recorded_at=now item_key quantity unit category bio=false packs=1 brand receipt_id description',
  ),
  receipts: T(
    'id=uuid household_id! fingerprint! store store_id purchased_at scanned_at=now total_cents currency=EUR reconciled=false deposit_cents=0 discount_cents=0 scan edited_at',
  ),
  household_recaps: T('household_id! week! text! updated_at=now language=en'),
  household_join_requests: T(
    'id=uuid household_id! user_id! display_name! household_name! status=pending created_at=now decided_at decided_by seen_at asked_notified_at decided_notified_at',
  ),
  item_lexicon: T(
    'term! emoji! category sightings=0 published=false created_at=now updated_at=now unit carbon food_group storage_tip',
  ),
};

/** What may exist only once. `when` narrows it, as a partial index does. */
export const UNIQUE = {
  households: [{ name: 'households_pkey', on: ['id'] }],
  household_members: [{ name: 'household_members_pkey', on: ['household_id', 'user_id'] }],
  shopping_lists: [{ name: 'shopping_lists_pkey', on: ['id'] }],
  recipes: [{ name: 'recipes_pkey', on: ['id'] }],
  list_items: [
    { name: 'list_items_pkey', on: ['id'] },
    { name: 'idx_items_unique_open', on: ['list_id', 'item_key'], when: (r) => !r.checked },
  ],
  pantry_items: [
    { name: 'pantry_items_pkey', on: ['id'] },
    { name: 'idx_pantry_household_key', on: ['household_id', 'item_key'] },
  ],
  price_entries: [{ name: 'price_entries_pkey', on: ['id'] }],
  receipts: [
    { name: 'receipts_pkey', on: ['id'] },
    { name: 'receipts_household_id_fingerprint_key', on: ['household_id', 'fingerprint'] },
  ],
  household_recaps: [{ name: 'household_recaps_pkey', on: ['household_id'] }],
  household_join_requests: [
    { name: 'household_join_requests_pkey', on: ['id'] },
    { name: 'idx_join_requests_pending', on: ['household_id', 'user_id'], when: (r) => r.status === 'pending' },
  ],
  item_lexicon: [{ name: 'item_lexicon_pkey', on: ['term'] }],
};
