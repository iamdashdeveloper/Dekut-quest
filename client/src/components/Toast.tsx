interface Props { message: string; }

export default function Toast({ message }: Props) {
  return (
    <div className="toast pixel-box" role="alert">
      {message}
    </div>
  );
}
