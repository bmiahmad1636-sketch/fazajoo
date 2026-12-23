import { indexedNetworkME08 } from "../utils/agencyMatchME04.js";
import { agencyPage } from "../utils/agencyWorkspaceAG01.js";

// One disposable worker per validated snapshot. Keep the compact index here,
// and send at most one page of ranked opportunities to the UI.
let index;
self.onmessage = ({data}) => {
  if (data.feed) index = indexedNetworkME08(data.feed);
  self.postMessage({requested:data.page, total:index.length, visible:agencyPage(index,data.page)});
};
