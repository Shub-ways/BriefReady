import { Fragment } from "react";

/** IDs separated by commas, each kept on one line. */
export function IdList({ ids }: { ids: readonly string[] }) {
  return ids.map((id, index) => (
    <Fragment key={id}>
      {index > 0 && ", "}
      <span className="id">{id}</span>
    </Fragment>
  ));
}
