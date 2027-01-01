import { readFileSync, writeFileSync, existsSync } from "node:fs";
const names =
  "photo_camera star_shine search arrow_forward arrow_back contrast light_mode dark_mode devices person account_circle language check bookmark bookmark_filled settings dashboard login logout lock shield security delete download comment reply send translate mail key add edit close public favorite check_circle group schedule more_vert chevron_right palette manage_accounts laptop_mac fingerprint history filter_list article visibility vpn_key verified_user admin_panel_settings local_florist calendar_today perm_media menu_book alt_route widgets view_quilt category person_edit sell description extension upload_file rss_feed menu open_in_new home home_filled auto_stories auto_stories_filled ink_pen arrow_upward code space_dashboard arrow_outward tune newsmode local_florist_filled edit_note verified".split(
    " ",
  );
const icons = Object.fromEntries(
  names.map((name) => [
    name,
    readFileSync(
      "node_modules/@material-symbols/svg-400/rounded/" + name.replace("_filled", "-fill") + ".svg",
      "utf8",
    )
      .replace(/<svg[^>]*>|<\/svg>/g, "")
      .trim(),
  ]),
);
const file = "src/components/symbols.json";
const content = JSON.stringify(icons);
if (!existsSync(file) || readFileSync(file, "utf8") !== content) writeFileSync(file, content);
