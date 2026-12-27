/** A post title whose hyphenated words ("Web-Based") never split across lines. */
export const BlogTitle = ({ children }: { children: string }) => (
  <>
    {children.split(/(\S+-\S+)/).map((part, i) =>
      i % 2 ? (
        <span key={i} className="whitespace-nowrap">
          {part}
        </span>
      ) : (
        part
      ),
    )}
  </>
);
