import FormHelperText from "@mui/material/FormHelperText";

/** A refusal can arrive when the user is somewhere else already, so it is announced. */
export function Announced({ children }: { children?: string }) {
  return children ? <span role="alert">{children}</span> : null;
}

/** For the parts of the panel that are not a text field with a line of its own. */
export default function FieldError({ children }: { children?: string }) {
  return children ? (
    <FormHelperText error sx={{ mt: 0.25, mx: 0 }}>
      <Announced>{children}</Announced>
    </FormHelperText>
  ) : null;
}
