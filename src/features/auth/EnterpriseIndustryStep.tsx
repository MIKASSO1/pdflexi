type Props = {
  companyName: string;
  onCompanyName: (value: string) => void;
  industry: string;
  onIndustry: (value: string) => void;
};

const INDUSTRIES = ["Banking & Finance", "Legal", "Healthcare", "Insurance", "Government", "Education"];

export default function EnterpriseIndustryStep({ companyName, onCompanyName, industry, onIndustry }: Props) {
  return (
    <div>
      <label className="authField">
        <span className="authLabel">Company name</span>
        <input
          className="authInput"
          type="text"
          value={companyName}
          onChange={(event) => onCompanyName(event.target.value)}
          placeholder="Northwind Legal"
          maxLength={80}
          data-autofocus
        />
      </label>

      <div role="group" aria-label="Industry" style={{ marginBottom: 18 }}>
        <span className="authLabel">Industry</span>
        <div className="authChips">
          {INDUSTRIES.map((item) => (
            <button
              key={item}
              type="button"
              className="authChip"
              aria-pressed={industry === item}
              onClick={() => onIndustry(industry === item ? "" : item)}
            >
              {item}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
