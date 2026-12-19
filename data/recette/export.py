"""One accounting entry line per action, in the import shape of the site's software.

Paris keeps its books in Sage, Lyon in EBP. The column sets below are the usual import columns of
each tool (date, journal, customer account, document, label, amount). IMPORT FORMAT TO BE VALIDATED
WITH THE ACCOUNTING FIRM before any real import.
"""

SAGE = ["Date", "Journal", "Compte", "Compte tiers", "N° pièce", "Libellé", "Débit", "Crédit"]
EBP = ["Date", "Code journal", "N° compte", "N° pièce", "Libellé", "Débit", "Crédit"]
A_VALIDER = "Format d'import à valider avec le cabinet comptable."


def montant(x):
    return f"{x:.2f}".replace(".", ",")


def jjmmaaaa(d):
    return d.strftime("%d/%m/%Y")


def ligne(site, d, journal, client, piece, libelle, debit):
    """Customer-side line (debit of the customer account) of a sales entry."""
    if site == "Paris":
        return dict(format="Sage", colonnes=SAGE,
                    ligne=[jjmmaaaa(d), journal, "411000", client, piece, libelle, montant(debit), ""])
    return dict(format="EBP", colonnes=EBP,
                ligne=[jjmmaaaa(d), journal, client, piece, libelle, montant(debit), ""])
